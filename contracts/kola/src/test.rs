extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, String,
};

use crate::{BuyerRecord, BuyerStatus, Error, Kola, KolaClient, Status};

/// Stellar assets use 7 decimal places.
const UNIT: i128 = 10_000_000;
const DAY: u64 = 86_400;
const START: u64 = 1_800_000_000;
const FEE_BPS: u32 = 50; // 0.5%
const GRACE: u64 = 7 * DAY;

/// The worked example from the README: $10,000 due in 60 days at a 97% ask.
const FACE: i128 = 10_000 * UNIT;
const ASK_BPS: u32 = 9_700;

struct Setup<'a> {
    env: Env,
    kola: KolaClient<'a>,
    token: TokenClient<'a>,
    admin: Address,
    treasury: Address,
    supplier: Address,
    buyer: Address,
    funder: Address,
}

impl Setup<'_> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        let supplier = Address::generate(&env);
        let buyer = Address::generate(&env);
        let funder = Address::generate(&env);

        let issuer = Address::generate(&env);
        let token_address = env.register_stellar_asset_contract_v2(issuer).address();
        let minter = StellarAssetClient::new(&env, &token_address);
        minter.mint(&funder, &(50_000 * UNIT));
        minter.mint(&buyer, &(50_000 * UNIT));

        let kola_address = env.register(
            Kola,
            (
                admin.clone(),
                token_address.clone(),
                treasury.clone(),
                FEE_BPS,
                GRACE,
            ),
        );

        let setup = Setup {
            kola: KolaClient::new(&env, &kola_address),
            token: TokenClient::new(&env, &token_address),
            env,
            admin,
            treasury,
            supplier,
            buyer,
            funder,
        };
        setup.verify(&setup.buyer, "Mainland Foods Ltd");
        setup
    }

    fn text(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }

    fn register(&self, buyer: &Address, name: &str) {
        self.kola.register_buyer(
            buyer,
            &self.text(name),
            &self.text("RC 1234567"),
            &self.text("NG"),
        );
    }

    /// Admin registers the buyer, then the buyer accepts.
    fn verify(&self, buyer: &Address, name: &str) {
        self.register(buyer, name);
        self.kola.accept_registration(buyer);
    }

    fn create_for(&self, buyer: &Address, seed: u8) -> Result<u64, Error> {
        self.kola
            .try_create_invoice(
                &self.supplier,
                buyer,
                &FACE,
                &ASK_BPS,
                &(START + 60 * DAY),
                &self.doc(seed),
            )
            .map(|ok| ok.unwrap())
            .map_err(|err| err.unwrap())
    }

    fn doc(&self, seed: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[seed; 32])
    }

    fn create(&self, seed: u8) -> u64 {
        self.kola.create_invoice(
            &self.supplier,
            &self.buyer,
            &FACE,
            &ASK_BPS,
            &(START + 60 * DAY),
            &self.doc(seed),
        )
    }

    fn create_confirmed(&self, seed: u8) -> u64 {
        let id = self.create(seed);
        self.kola.confirm(&id);
        id
    }

    fn create_funded(&self, seed: u8) -> u64 {
        let id = self.create_confirmed(seed);
        self.kola.fund(&self.funder, &id);
        id
    }

    fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    /// The address that signed the most recent top-level call.
    fn last_signer(&self) -> Address {
        self.env.auths().first().expect("a signature").0.clone()
    }
}

// ----- Full lifecycle --------------------------------------------------------

#[test]
fn happy_path_moves_money_exactly_as_quoted() {
    let s = Setup::new();
    let id = s.create(1);
    assert_eq!(id, 1);
    assert_eq!(s.kola.invoice(&id).status, Status::Issued);

    s.kola.confirm(&id);
    assert_eq!(s.kola.invoice(&id).status, Status::Confirmed);

    let quote = s.kola.fund(&s.funder, &id);
    assert_eq!(quote.price, 9_700 * UNIT);
    assert_eq!(quote.fee, 50 * UNIT);
    assert_eq!(quote.supplier_receives, 9_650 * UNIT);
    assert_eq!(s.token.balance(&s.supplier), 9_650 * UNIT);
    assert_eq!(s.token.balance(&s.treasury), 50 * UNIT);
    assert_eq!(s.token.balance(&s.funder), (50_000 - 9_700) * UNIT);

    s.set_time(START + 59 * DAY);
    s.kola.repay(&s.buyer, &id);
    assert_eq!(s.token.balance(&s.funder), (50_000 - 9_700 + 10_000) * UNIT);
    assert_eq!(s.token.balance(&s.buyer), 40_000 * UNIT);

    let invoice = s.kola.invoice(&id);
    assert_eq!(invoice.status, Status::Repaid);
    assert_eq!(invoice.funder, Some(s.funder.clone()));
    assert_eq!(invoice.closed_at, Some(START + 59 * DAY));
}

#[test]
fn contract_never_holds_funds() {
    let s = Setup::new();
    let id = s.create_funded(1);
    assert_eq!(s.token.balance(&s.kola.address), 0);
    s.kola.repay(&s.buyer, &id);
    assert_eq!(s.token.balance(&s.kola.address), 0);
}

#[test]
fn buyer_record_tracks_on_time_late_and_default() {
    let s = Setup::new();
    let due = START + 60 * DAY;

    let on_time = s.create_funded(1);
    let late = s.create_funded(2);
    let defaulted = s.create_funded(3);
    let rejected = s.create(4);
    s.kola.reject(&rejected);

    s.set_time(due);
    s.kola.repay(&s.buyer, &on_time);
    s.set_time(due + 1);
    s.kola.repay(&s.buyer, &late);
    s.set_time(due + GRACE + 1);
    s.kola.mark_defaulted(&defaulted);

    assert_eq!(
        s.kola.buyer_record(&s.buyer),
        BuyerRecord {
            confirmed: 3,
            rejected: 1,
            repaid_on_time: 1,
            repaid_late: 1,
            defaulted: 1,
            volume_repaid: 2 * FACE,
        }
    );
}

#[test]
fn defaulted_invoice_can_still_be_repaid_and_counts_as_late() {
    let s = Setup::new();
    let id = s.create_funded(1);
    s.set_time(START + 60 * DAY + GRACE + 1);
    s.kola.mark_defaulted(&id);
    assert_eq!(s.kola.invoice(&id).status, Status::Defaulted);

    s.kola.repay(&s.buyer, &id);
    assert_eq!(s.kola.invoice(&id).status, Status::Repaid);
    let record = s.kola.buyer_record(&s.buyer);
    assert_eq!(record.repaid_late, 1);
    assert_eq!(record.defaulted, 1, "a default stays on the record");
}

#[test]
fn anyone_can_repay_on_the_buyers_behalf() {
    let s = Setup::new();
    let id = s.create_funded(1);
    let bank = Address::generate(&s.env);
    StellarAssetClient::new(&s.env, &s.token.address).mint(&bank, &FACE);

    s.kola.repay(&bank, &id);
    assert_eq!(s.token.balance(&bank), 0);
    assert_eq!(s.kola.buyer_record(&s.buyer).repaid_on_time, 1);
}

// ----- Who must sign ---------------------------------------------------------

#[test]
fn each_step_is_signed_by_the_right_party() {
    let s = Setup::new();
    let id = s.create(1);
    assert_eq!(s.last_signer(), s.supplier);
    s.kola.confirm(&id);
    assert_eq!(s.last_signer(), s.buyer);
    s.kola.fund(&s.funder, &id);
    assert_eq!(s.last_signer(), s.funder);
    s.kola.repay(&s.buyer, &id);
    assert_eq!(s.last_signer(), s.buyer);
}

#[test]
fn confirm_fails_without_the_buyers_signature() {
    let s = Setup::new();
    let id = s.create(1);
    s.env.set_auths(&[]);
    assert!(s.kola.try_confirm(&id).is_err());
    assert_eq!(s.kola.invoice(&id).status, Status::Issued);
}

#[test]
fn admin_calls_are_signed_by_the_admin() {
    let s = Setup::new();
    s.kola.set_paused(&true);
    assert_eq!(s.last_signer(), s.admin);
    s.kola.update_config(&100, &s.treasury, &DAY);
    assert_eq!(s.last_signer(), s.admin);

    s.env.set_auths(&[]);
    assert!(s.kola.try_set_paused(&false).is_err());
}

// ----- Fraud guards ----------------------------------------------------------

#[test]
fn same_document_cannot_back_two_live_invoices() {
    let s = Setup::new();
    s.create(1);
    let again = s.kola.try_create_invoice(
        &s.supplier,
        &s.buyer,
        &FACE,
        &ASK_BPS,
        &(START + 30 * DAY),
        &s.doc(1),
    );
    assert_eq!(again, Err(Ok(Error::DuplicateDocument)));
}

#[test]
fn document_stays_locked_after_funding_and_repayment() {
    let s = Setup::new();
    let id = s.create_funded(1);
    s.kola.repay(&s.buyer, &id);
    assert_eq!(s.kola.invoice_for_doc(&s.doc(1)), Some(id));
    let again = s.kola.try_create_invoice(
        &s.supplier,
        &s.buyer,
        &FACE,
        &ASK_BPS,
        &(START + 30 * DAY),
        &s.doc(1),
    );
    assert_eq!(again, Err(Ok(Error::DuplicateDocument)));
}

#[test]
fn document_is_released_after_reject_or_cancel() {
    let s = Setup::new();
    let rejected = s.create(1);
    s.kola.reject(&rejected);
    assert_eq!(s.kola.invoice_for_doc(&s.doc(1)), None);
    assert_eq!(s.create(1), 2);

    let cancelled = s.create(2);
    s.kola.cancel(&cancelled);
    assert_eq!(s.kola.invoice_for_doc(&s.doc(2)), None);
    assert_eq!(s.create(2), 4);
}

#[test]
fn unconfirmed_invoice_cannot_be_funded() {
    let s = Setup::new();
    let id = s.create(1);
    assert_eq!(
        s.kola.try_fund(&s.funder, &id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn rejected_invoice_cannot_be_funded() {
    let s = Setup::new();
    let id = s.create(1);
    s.kola.reject(&id);
    assert_eq!(
        s.kola.try_fund(&s.funder, &id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn invoice_cannot_be_funded_twice() {
    let s = Setup::new();
    let id = s.create_funded(1);
    assert_eq!(
        s.kola.try_fund(&s.funder, &id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn supplier_cannot_fund_their_own_invoice() {
    let s = Setup::new();
    let id = s.create_confirmed(1);
    assert_eq!(s.kola.try_fund(&s.supplier, &id), Err(Ok(Error::SameParty)));
}

#[test]
fn buyer_cannot_withdraw_a_confirmation() {
    let s = Setup::new();
    let id = s.create_confirmed(1);
    assert_eq!(s.kola.try_reject(&id), Err(Ok(Error::InvalidStatus)));
}

#[test]
fn supplier_cannot_cancel_after_funding() {
    let s = Setup::new();
    let id = s.create_funded(1);
    assert_eq!(s.kola.try_cancel(&id), Err(Ok(Error::InvalidStatus)));
}

// ----- Time rules ------------------------------------------------------------

#[test]
fn matured_invoice_cannot_be_confirmed_or_funded() {
    let s = Setup::new();
    let issued = s.create(1);
    let confirmed = s.create_confirmed(2);
    s.set_time(START + 60 * DAY);
    assert_eq!(s.kola.try_confirm(&issued), Err(Ok(Error::InvoiceMatured)));
    assert_eq!(
        s.kola.try_fund(&s.funder, &confirmed),
        Err(Ok(Error::InvoiceMatured))
    );
}

#[test]
fn default_waits_for_the_grace_period() {
    let s = Setup::new();
    let id = s.create_funded(1);
    s.set_time(START + 60 * DAY + GRACE);
    assert_eq!(
        s.kola.try_mark_defaulted(&id),
        Err(Ok(Error::GracePeriodActive))
    );
    s.set_time(START + 60 * DAY + GRACE + 1);
    s.kola.mark_defaulted(&id);
    assert_eq!(s.kola.invoice(&id).status, Status::Defaulted);
}

#[test]
fn only_funded_invoices_can_default_or_be_repaid() {
    let s = Setup::new();
    let id = s.create_confirmed(1);
    s.set_time(START + 365 * DAY);
    assert_eq!(
        s.kola.try_mark_defaulted(&id),
        Err(Ok(Error::InvalidStatus))
    );
    assert_eq!(
        s.kola.try_repay(&s.buyer, &id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn repaid_invoice_cannot_be_repaid_again() {
    let s = Setup::new();
    let id = s.create_funded(1);
    s.kola.repay(&s.buyer, &id);
    assert_eq!(
        s.kola.try_repay(&s.buyer, &id),
        Err(Ok(Error::InvalidStatus))
    );
}

// ----- Input validation ------------------------------------------------------

#[test]
fn create_rejects_bad_input() {
    let s = Setup::new();
    let due = START + 60 * DAY;
    let create = |buyer: &Address, face: i128, ask: u32, due: u64| {
        s.kola
            .try_create_invoice(&s.supplier, buyer, &face, &ask, &due, &s.doc(9))
    };

    assert_eq!(
        create(&s.buyer, 0, ASK_BPS, due),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        create(&s.buyer, -1, ASK_BPS, due),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        create(&s.buyer, FACE, 4_999, due),
        Err(Ok(Error::InvalidAskRate))
    );
    assert_eq!(
        create(&s.buyer, FACE, 10_001, due),
        Err(Ok(Error::InvalidAskRate))
    );
    assert_eq!(
        create(&s.buyer, FACE, ASK_BPS, START),
        Err(Ok(Error::DueDateInPast))
    );
    assert_eq!(
        create(&s.supplier, FACE, ASK_BPS, due),
        Err(Ok(Error::SameParty))
    );
    assert_eq!(
        create(&s.buyer, i128::MAX, ASK_BPS, due),
        Err(Ok(Error::AmountTooLarge))
    );
}

#[test]
fn missing_invoice_is_reported() {
    let s = Setup::new();
    assert_eq!(s.kola.try_invoice(&42), Err(Ok(Error::InvoiceNotFound)));
    assert_eq!(s.kola.try_confirm(&42), Err(Ok(Error::InvoiceNotFound)));
}

#[test]
fn quote_rounds_down_in_favour_of_the_funder() {
    let s = Setup::new();
    // 1 base unit short of a round number: fee and price both round down.
    let id = s.kola.create_invoice(
        &s.supplier,
        &s.buyer,
        &(FACE - 1),
        &ASK_BPS,
        &(START + 60 * DAY),
        &s.doc(1),
    );
    let quote = s.kola.quote(&id);
    assert!(quote.price <= (FACE - 1) * ASK_BPS as i128 / 10_000);
    assert_eq!(quote.supplier_receives + quote.fee, quote.price);
}

// ----- Admin -----------------------------------------------------------------

#[test]
fn fee_is_capped() {
    let s = Setup::new();
    assert_eq!(
        s.kola.try_update_config(&501, &s.treasury, &GRACE),
        Err(Ok(Error::InvalidFee))
    );
    s.kola.update_config(&500, &s.treasury, &GRACE);
    assert_eq!(s.kola.config().fee_bps, 500);
}

#[test]
fn zero_fee_skips_the_treasury_transfer() {
    let s = Setup::new();
    s.kola.update_config(&0, &s.treasury, &GRACE);
    let id = s.create_confirmed(1);
    let quote = s.kola.fund(&s.funder, &id);
    assert_eq!(quote.fee, 0);
    assert_eq!(s.token.balance(&s.supplier), 9_700 * UNIT);
    assert_eq!(s.token.balance(&s.treasury), 0);
}

#[test]
fn pause_blocks_new_business_but_never_blocks_exits() {
    let s = Setup::new();
    let funded = s.create_funded(1);
    let issued = s.create(2);
    let confirmed = s.create_confirmed(3);
    let to_cancel = s.create(4);
    s.kola.set_paused(&true);

    assert_eq!(
        s.kola.try_create_invoice(
            &s.supplier,
            &s.buyer,
            &FACE,
            &ASK_BPS,
            &(START + 60 * DAY),
            &s.doc(5)
        ),
        Err(Ok(Error::Paused))
    );
    assert_eq!(s.kola.try_confirm(&issued), Err(Ok(Error::Paused)));
    assert_eq!(
        s.kola.try_fund(&s.funder, &confirmed),
        Err(Ok(Error::Paused))
    );

    // Exits still work.
    s.kola.repay(&s.buyer, &funded);
    s.kola.reject(&issued);
    s.kola.cancel(&to_cancel);

    s.kola.set_paused(&false);
    s.kola.fund(&s.funder, &confirmed);
}

// ----- Verified buyer registry -----------------------------------------------

#[test]
fn supplier_cannot_invent_a_buyer_wallet() {
    let s = Setup::new();
    // The attack the registry exists for: the supplier makes a second wallet,
    // names it as the buyer, and would confirm their own invoice.
    let fake_buyer = Address::generate(&s.env);
    assert_eq!(s.create_for(&fake_buyer, 1), Err(Error::BuyerNotVerified));
}

#[test]
fn registered_buyer_must_accept_before_being_invoiced() {
    let s = Setup::new();
    let buyer = Address::generate(&s.env);
    s.register(&buyer, "Lekki Retail Ltd");
    assert_eq!(s.kola.buyer_profile(&buyer).status, BuyerStatus::Pending);
    assert_eq!(s.create_for(&buyer, 1), Err(Error::BuyerNotVerified));

    s.kola.accept_registration(&buyer);
    let profile = s.kola.buyer_profile(&buyer);
    assert_eq!(profile.status, BuyerStatus::Verified);
    assert_eq!(profile.verified_at, Some(START));
    assert_eq!(profile.name, s.text("Lekki Retail Ltd"));
    assert!(s.create_for(&buyer, 1).is_ok());
}

#[test]
fn registration_needs_the_admin_and_acceptance_needs_the_buyer() {
    let s = Setup::new();
    let buyer = Address::generate(&s.env);
    s.register(&buyer, "Lekki Retail Ltd");
    assert_eq!(s.last_signer(), s.admin);
    s.kola.accept_registration(&buyer);
    assert_eq!(s.last_signer(), buyer);

    s.env.set_auths(&[]);
    let other = Address::generate(&s.env);
    assert!(s
        .kola
        .try_register_buyer(&other, &s.text("X Ltd"), &s.text("RC 1"), &s.text("NG"))
        .is_err());
}

#[test]
fn acceptance_requires_a_pending_registration() {
    let s = Setup::new();
    let unknown = Address::generate(&s.env);
    assert_eq!(
        s.kola.try_accept_registration(&unknown),
        Err(Ok(Error::BuyerNotFound))
    );
    // Already verified in setup.
    assert_eq!(
        s.kola.try_accept_registration(&s.buyer),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn profile_details_are_validated() {
    let s = Setup::new();
    let buyer = Address::generate(&s.env);
    let register = |name: &str, reg: &str, country: &str| {
        s.kola
            .try_register_buyer(&buyer, &s.text(name), &s.text(reg), &s.text(country))
    };
    let long_name = "N".repeat(81);
    let long_reg = "R".repeat(33);

    assert_eq!(register("", "RC 1", "NG"), Err(Ok(Error::InvalidProfile)));
    assert_eq!(
        register(&long_name, "RC 1", "NG"),
        Err(Ok(Error::InvalidProfile))
    );
    assert_eq!(register("A Ltd", "", "NG"), Err(Ok(Error::InvalidProfile)));
    assert_eq!(
        register("A Ltd", &long_reg, "NG"),
        Err(Ok(Error::InvalidProfile))
    );
    assert_eq!(
        register("A Ltd", "RC 1", "NGA"),
        Err(Ok(Error::InvalidProfile))
    );
    assert!(register("A Ltd", "RC 1", "GH").is_ok());
}

#[test]
fn suspended_buyer_blocks_new_business_but_can_still_repay() {
    let s = Setup::new();
    let funded = s.create_funded(1);
    let issued = s.create(2);
    let confirmed = s.create_confirmed(3);
    let to_reject = s.create(4);

    s.kola.suspend_buyer(&s.buyer);
    assert_eq!(s.last_signer(), s.admin);
    assert_eq!(
        s.kola.buyer_profile(&s.buyer).status,
        BuyerStatus::Suspended
    );

    assert_eq!(s.create_for(&s.buyer, 5), Err(Error::BuyerNotVerified));
    assert_eq!(
        s.kola.try_confirm(&issued),
        Err(Ok(Error::BuyerNotVerified))
    );
    assert_eq!(
        s.kola.try_fund(&s.funder, &confirmed),
        Err(Ok(Error::BuyerNotVerified))
    );

    // Exits still work.
    s.kola.repay(&s.buyer, &funded);
    s.kola.reject(&to_reject);
}

#[test]
fn reinstating_a_buyer_needs_fresh_acceptance_and_keeps_its_record() {
    let s = Setup::new();
    let id = s.create_funded(1);
    s.kola.repay(&s.buyer, &id);
    s.kola.suspend_buyer(&s.buyer);

    s.register(&s.buyer, "Mainland Foods Ltd");
    assert_eq!(s.kola.buyer_profile(&s.buyer).status, BuyerStatus::Pending);
    assert_eq!(s.create_for(&s.buyer, 2), Err(Error::BuyerNotVerified));

    s.kola.accept_registration(&s.buyer);
    assert!(s.create_for(&s.buyer, 2).is_ok());
    assert_eq!(s.kola.buyer_record(&s.buyer).repaid_on_time, 1);
}
