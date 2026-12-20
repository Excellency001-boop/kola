//! # Kola
//!
//! Buyer-confirmed invoice financing (reverse factoring) on Soroban.
//!
//! 1. A supplier registers an invoice: who owes it, how much, when, and the
//!    SHA-256 of the invoice document.
//! 2. The named buyer confirms the debt on-chain, or rejects it.
//! 3. A funder buys the confirmed invoice at the supplier's ask. The supplier
//!    is paid at once, less a protocol fee.
//! 4. At maturity the buyer pays the face value, straight to the funder.
//!
//! Fraud guards enforced by the contract:
//! - **Verified buyers only:** an invoice can name only a buyer in the
//!   registry. The admin records the company's details; the company then
//!   accepts them by signing from the address, proving it controls it. A
//!   supplier cannot invent a buyer wallet and confirm their own invoice.
//! - **Buyer confirmation:** only the named buyer can confirm, and only
//!   confirmed invoices can be funded.
//! - **No double financing:** a document hash can back only one live invoice.
//!
//! What the registry cannot prove on its own is that the details the admin
//! recorded are true: that check (KYB) happens off-chain.
//!
//! The contract never holds funds. Every payment goes directly from payer to
//! payee inside the same transaction.
#![no_std]

mod errors;
mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_invariants;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, BytesN, Env, String};

pub use errors::Error;
pub use types::{BuyerProfile, BuyerRecord, BuyerStatus, Config, FundingQuote, Invoice, Status};

use types::{BPS_DENOMINATOR, MAX_FEE_BPS, MAX_NAME_LEN, MAX_REGISTRATION_LEN, MIN_ASK_BPS};

#[contract]
pub struct Kola;

#[contractimpl]
impl Kola {
    /// Sets the settlement token, fee and grace period. Runs once, at deploy.
    pub fn __constructor(
        env: Env,
        admin: Address,
        token: Address,
        treasury: Address,
        fee_bps: u32,
        grace_period: u64,
    ) {
        if fee_bps > MAX_FEE_BPS {
            panic_with_error!(&env, Error::InvalidFee);
        }
        storage::set_config(
            &env,
            &Config {
                admin,
                token,
                treasury,
                fee_bps,
                grace_period,
            },
        );
        storage::extend_instance(&env);
    }

    // ----- Admin -------------------------------------------------------------

    /// Changes the fee, treasury and grace period. Admin only. Applies to
    /// invoices funded or defaulted after the change.
    pub fn update_config(
        env: Env,
        fee_bps: u32,
        treasury: Address,
        grace_period: u64,
    ) -> Result<(), Error> {
        let mut config = storage::config(&env);
        config.admin.require_auth();
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::InvalidFee);
        }
        config.fee_bps = fee_bps;
        config.treasury = treasury.clone();
        config.grace_period = grace_period;
        storage::set_config(&env, &config);
        storage::extend_instance(&env);

        events::ConfigUpdated {
            fee_bps,
            treasury,
            grace_period,
        }
        .publish(&env);
        Ok(())
    }

    /// Stops new invoices, confirmations and funding. Admin only.
    ///
    /// Exits stay open while paused: buyers can still reject and repay,
    /// suppliers can still cancel, and defaults can still be recorded, so
    /// money owed to funders can always move.
    pub fn set_paused(env: Env, paused: bool) {
        storage::config(&env).admin.require_auth();
        storage::set_paused(&env, paused);
        storage::extend_instance(&env);
        events::PauseChanged { paused }.publish(&env);
    }

    // ----- Buyer registry ----------------------------------------------------

    /// Records a buyer company's details, after the admin has checked them
    /// off-chain. Admin only. The buyer must then call `accept_registration`
    /// from this address before it can be named on invoices.
    ///
    /// Registering an existing buyer again (to correct details or to
    /// reinstate a suspended one) resets it to Pending. Its repayment record
    /// is kept.
    pub fn register_buyer(
        env: Env,
        buyer: Address,
        name: String,
        registration_id: String,
        country: String,
    ) -> Result<(), Error> {
        storage::config(&env).admin.require_auth();
        if name.is_empty()
            || name.len() > MAX_NAME_LEN
            || registration_id.is_empty()
            || registration_id.len() > MAX_REGISTRATION_LEN
            || country.len() != 2
        {
            return Err(Error::InvalidProfile);
        }

        let profile = BuyerProfile {
            name: name.clone(),
            registration_id: registration_id.clone(),
            country: country.clone(),
            status: BuyerStatus::Pending,
            registered_at: env.ledger().timestamp(),
            verified_at: None,
        };
        storage::set_buyer_profile(&env, &buyer, &profile);

        events::BuyerRegistered {
            buyer,
            name,
            registration_id,
            country,
        }
        .publish(&env);
        Ok(())
    }

    /// Accepts the details the admin recorded. Signed by the buyer, which
    /// proves the company controls this address.
    pub fn accept_registration(env: Env, buyer: Address) -> Result<(), Error> {
        buyer.require_auth();
        let mut profile = storage::buyer_profile(&env, &buyer).ok_or(Error::BuyerNotFound)?;
        if profile.status != BuyerStatus::Pending {
            return Err(Error::InvalidStatus);
        }

        profile.status = BuyerStatus::Verified;
        profile.verified_at = Some(env.ledger().timestamp());
        storage::set_buyer_profile(&env, &buyer, &profile);

        events::BuyerVerified { buyer }.publish(&env);
        Ok(())
    }

    /// Stops a buyer being named on new invoices, confirming, or being funded
    /// against. Admin only. The buyer can still reject and repay.
    pub fn suspend_buyer(env: Env, buyer: Address) -> Result<(), Error> {
        storage::config(&env).admin.require_auth();
        let mut profile = storage::buyer_profile(&env, &buyer).ok_or(Error::BuyerNotFound)?;

        profile.status = BuyerStatus::Suspended;
        storage::set_buyer_profile(&env, &buyer, &profile);

        events::BuyerSuspended { buyer }.publish(&env);
        Ok(())
    }

    // ----- Supplier ----------------------------------------------------------

    /// Registers an invoice and returns its id. Signed by the supplier.
    ///
    /// `ask_bps` is the share of `face_value` the supplier accepts to be paid
    /// early, e.g. 9_700 for 97%.
    pub fn create_invoice(
        env: Env,
        supplier: Address,
        buyer: Address,
        face_value: i128,
        ask_bps: u32,
        due_date: u64,
        doc_hash: BytesN<32>,
    ) -> Result<u64, Error> {
        supplier.require_auth();
        ensure_not_paused(&env)?;

        if face_value <= 0 {
            return Err(Error::InvalidAmount);
        }
        if !(MIN_ASK_BPS..=BPS_DENOMINATOR).contains(&ask_bps) {
            return Err(Error::InvalidAskRate);
        }
        let now = env.ledger().timestamp();
        if due_date <= now {
            return Err(Error::DueDateInPast);
        }
        if supplier == buyer {
            return Err(Error::SameParty);
        }
        ensure_verified_buyer(&env, &buyer)?;
        if storage::invoice_for_doc(&env, &doc_hash).is_some() {
            return Err(Error::DuplicateDocument);
        }
        // Reject amounts the pricing maths could not handle later.
        quote_amounts(face_value, ask_bps, storage::config(&env).fee_bps)?;

        let id = storage::next_invoice_id(&env);
        let invoice = Invoice {
            id,
            supplier: supplier.clone(),
            buyer: buyer.clone(),
            face_value,
            ask_bps,
            due_date,
            doc_hash: doc_hash.clone(),
            status: Status::Issued,
            funder: None,
            created_at: now,
            confirmed_at: None,
            funded_at: None,
            closed_at: None,
        };
        storage::set_invoice(&env, &invoice);
        storage::lock_doc(&env, &doc_hash, id);
        storage::extend_instance(&env);

        events::InvoiceCreated {
            id,
            supplier,
            buyer,
            face_value,
            ask_bps,
            due_date,
            doc_hash,
        }
        .publish(&env);
        Ok(id)
    }

    /// Withdraws an invoice that has not been funded. Signed by the supplier.
    /// Frees its document hash.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = storage::invoice(&env, id)?;
        invoice.supplier.require_auth();
        if !matches!(invoice.status, Status::Issued | Status::Confirmed) {
            return Err(Error::InvalidStatus);
        }

        invoice.status = Status::Cancelled;
        invoice.closed_at = Some(env.ledger().timestamp());
        storage::set_invoice(&env, &invoice);
        storage::release_doc(&env, &invoice.doc_hash);

        events::InvoiceCancelled {
            id,
            supplier: invoice.supplier,
        }
        .publish(&env);
        Ok(())
    }

    // ----- Buyer -------------------------------------------------------------

    /// Acknowledges the debt. Signed by the invoice's buyer. Once confirmed,
    /// the buyer cannot take it back.
    pub fn confirm(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = storage::invoice(&env, id)?;
        invoice.buyer.require_auth();
        ensure_not_paused(&env)?;
        if invoice.status != Status::Issued {
            return Err(Error::InvalidStatus);
        }
        ensure_verified_buyer(&env, &invoice.buyer)?;
        let now = env.ledger().timestamp();
        if now >= invoice.due_date {
            return Err(Error::InvoiceMatured);
        }

        invoice.status = Status::Confirmed;
        invoice.confirmed_at = Some(now);
        storage::set_invoice(&env, &invoice);

        let mut record = storage::buyer_record(&env, &invoice.buyer);
        record.confirmed += 1;
        storage::set_buyer_record(&env, &invoice.buyer, &record);

        events::InvoiceConfirmed {
            id,
            buyer: invoice.buyer,
        }
        .publish(&env);
        Ok(())
    }

    /// Disputes an invoice the buyer does not recognise. Signed by the
    /// invoice's buyer. Frees its document hash.
    pub fn reject(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = storage::invoice(&env, id)?;
        invoice.buyer.require_auth();
        if invoice.status != Status::Issued {
            return Err(Error::InvalidStatus);
        }

        invoice.status = Status::Rejected;
        invoice.closed_at = Some(env.ledger().timestamp());
        storage::set_invoice(&env, &invoice);
        storage::release_doc(&env, &invoice.doc_hash);

        let mut record = storage::buyer_record(&env, &invoice.buyer);
        record.rejected += 1;
        storage::set_buyer_record(&env, &invoice.buyer, &record);

        events::InvoiceRejected {
            id,
            buyer: invoice.buyer,
        }
        .publish(&env);
        Ok(())
    }

    // ----- Funder ------------------------------------------------------------

    /// Buys a confirmed invoice at the supplier's ask. Signed by the funder.
    ///
    /// The funder pays the price; the supplier receives it less the fee, and
    /// the treasury receives the fee. The funder then holds the claim to the
    /// full face value.
    pub fn fund(env: Env, funder: Address, id: u64) -> Result<FundingQuote, Error> {
        funder.require_auth();
        ensure_not_paused(&env)?;

        let mut invoice = storage::invoice(&env, id)?;
        if invoice.status != Status::Confirmed {
            return Err(Error::InvalidStatus);
        }
        let now = env.ledger().timestamp();
        if now >= invoice.due_date {
            return Err(Error::InvoiceMatured);
        }
        if funder == invoice.supplier {
            return Err(Error::SameParty);
        }
        ensure_verified_buyer(&env, &invoice.buyer)?;

        let config = storage::config(&env);
        let quote = quote_amounts(invoice.face_value, invoice.ask_bps, config.fee_bps)?;

        let token = token::Client::new(&env, &config.token);
        token.transfer(&funder, &invoice.supplier, &quote.supplier_receives);
        if quote.fee > 0 {
            token.transfer(&funder, &config.treasury, &quote.fee);
        }

        invoice.status = Status::Funded;
        invoice.funder = Some(funder.clone());
        invoice.funded_at = Some(now);
        storage::set_invoice(&env, &invoice);
        storage::extend_instance(&env);

        events::InvoiceFunded {
            id,
            funder,
            price: quote.price,
            fee: quote.fee,
            supplier_receives: quote.supplier_receives,
        }
        .publish(&env);
        Ok(quote)
    }

    // ----- Settlement --------------------------------------------------------

    /// Pays the face value to the funder. Signed by the payer, who is usually
    /// the buyer but can be anyone paying on the buyer's behalf. Also settles
    /// an invoice already marked defaulted, which counts as a late payment.
    pub fn repay(env: Env, payer: Address, id: u64) -> Result<(), Error> {
        payer.require_auth();

        let mut invoice = storage::invoice(&env, id)?;
        if !matches!(invoice.status, Status::Funded | Status::Defaulted) {
            return Err(Error::InvalidStatus);
        }
        let funder = invoice
            .funder
            .clone()
            .expect("funded invoices always have a funder");
        let now = env.ledger().timestamp();
        let on_time = invoice.status == Status::Funded && now <= invoice.due_date;

        let config = storage::config(&env);
        token::Client::new(&env, &config.token).transfer(&payer, &funder, &invoice.face_value);

        invoice.status = Status::Repaid;
        invoice.closed_at = Some(now);
        storage::set_invoice(&env, &invoice);

        let mut record = storage::buyer_record(&env, &invoice.buyer);
        if on_time {
            record.repaid_on_time += 1;
        } else {
            record.repaid_late += 1;
        }
        record.volume_repaid = record
            .volume_repaid
            .checked_add(invoice.face_value)
            .ok_or(Error::AmountTooLarge)?;
        storage::set_buyer_record(&env, &invoice.buyer, &record);

        events::InvoiceRepaid {
            id,
            payer,
            funder,
            amount: invoice.face_value,
            on_time,
        }
        .publish(&env);
        Ok(())
    }

    /// Records a default once the due date and grace period have passed
    /// without payment. Anyone can call it; the result is the same whoever
    /// does. The invoice can still be repaid afterwards.
    pub fn mark_defaulted(env: Env, id: u64) -> Result<(), Error> {
        let mut invoice = storage::invoice(&env, id)?;
        if invoice.status != Status::Funded {
            return Err(Error::InvalidStatus);
        }
        let config = storage::config(&env);
        let now = env.ledger().timestamp();
        let deadline = invoice.due_date.saturating_add(config.grace_period);
        if now <= deadline {
            return Err(Error::GracePeriodActive);
        }

        invoice.status = Status::Defaulted;
        invoice.closed_at = Some(now);
        storage::set_invoice(&env, &invoice);

        let mut record = storage::buyer_record(&env, &invoice.buyer);
        record.defaulted += 1;
        storage::set_buyer_record(&env, &invoice.buyer, &record);

        events::InvoiceDefaulted {
            id,
            buyer: invoice.buyer,
        }
        .publish(&env);
        Ok(())
    }

    // ----- Reads -------------------------------------------------------------

    pub fn invoice(env: Env, id: u64) -> Result<Invoice, Error> {
        storage::invoice(&env, id)
    }

    /// Number of invoices ever created. Ids run from 1 to this number.
    pub fn invoice_count(env: Env) -> u64 {
        storage::invoice_count(&env)
    }

    /// The live invoice backed by this document hash, if any.
    pub fn invoice_for_doc(env: Env, doc_hash: BytesN<32>) -> Option<u64> {
        storage::invoice_for_doc(&env, &doc_hash)
    }

    /// What funding this invoice would cost now, and who would receive what.
    pub fn quote(env: Env, id: u64) -> Result<FundingQuote, Error> {
        let invoice = storage::invoice(&env, id)?;
        quote_amounts(
            invoice.face_value,
            invoice.ask_bps,
            storage::config(&env).fee_bps,
        )
    }

    /// Who a buyer address belongs to, and whether it is verified.
    pub fn buyer_profile(env: Env, buyer: Address) -> Result<BuyerProfile, Error> {
        storage::buyer_profile(&env, &buyer).ok_or(Error::BuyerNotFound)
    }

    pub fn buyer_record(env: Env, buyer: Address) -> BuyerRecord {
        storage::buyer_record(&env, &buyer)
    }

    pub fn config(env: Env) -> Config {
        storage::config(&env)
    }

    pub fn is_paused(env: Env) -> bool {
        storage::is_paused(&env)
    }
}

fn ensure_not_paused(env: &Env) -> Result<(), Error> {
    if storage::is_paused(env) {
        Err(Error::Paused)
    } else {
        Ok(())
    }
}

fn ensure_verified_buyer(env: &Env, buyer: &Address) -> Result<(), Error> {
    match storage::buyer_profile(env, buyer) {
        Some(profile) if profile.status == BuyerStatus::Verified => Ok(()),
        _ => Err(Error::BuyerNotVerified),
    }
}

/// Splits a funding payment. Rounds down, so the supplier and treasury are
/// never paid more than the funder sends.
fn quote_amounts(face_value: i128, ask_bps: u32, fee_bps: u32) -> Result<FundingQuote, Error> {
    let bps = |rate: u32| -> Result<i128, Error> {
        face_value
            .checked_mul(rate as i128)
            .map(|v| v / BPS_DENOMINATOR as i128)
            .ok_or(Error::AmountTooLarge)
    };
    let price = bps(ask_bps)?;
    let fee = bps(fee_bps)?;
    // MIN_ASK_BPS (50%) is far above MAX_FEE_BPS (5%), so this stays positive
    // for any face value large enough to matter.
    let supplier_receives = price - fee;
    if supplier_receives <= 0 {
        return Err(Error::InvalidAmount);
    }
    Ok(FundingQuote {
        price,
        fee,
        supplier_receives,
        face_value,
    })
}
