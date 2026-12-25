# Security model

This covers what the Kola contract ([contracts/kola/src](contracts/kola/src)) protects, whom it trusts, and how each guard is tested. It is a testnet project and has had no external audit.

## What it protects

| Asset | Where it lives | Guard |
|---|---|---|
| The funder's payment | Moves funder → supplier and funder → treasury inside `fund` | Only a `Confirmed` invoice, before its due date, from a funder who isn't the supplier |
| The funder's claim | `Invoice.funder` | Set once in `fund`; `repay` always pays that address, whoever pays |
| The buyer's acknowledgement | `Invoice.status = Confirmed` | Only the buyer's signature; it can't be withdrawn |
| Document uniqueness | `DocHash(sha256) → id` | One live invoice per document |
| The buyer's reputation | `BuyerRecord` | Changed only by the buyer's own actions and by defaults |

The contract holds no funds at any point (`contract_never_holds_funds`), so there's no balance to drain and no withdrawal path to attack.

## Roles and what each can do

| Role | Can | Cannot |
|---|---|---|
| Admin | Register and suspend buyers; pause; change fee (≤ 5%), treasury and grace period | Move anyone's money; change an invoice; block repay, reject or cancel; upgrade the code |
| Supplier | Create invoices against verified buyers; cancel before funding | Name an unverified or invented buyer; fund its own invoice; cancel after funding |
| Buyer | Accept its registration; confirm or reject; repay | Withdraw a confirmation; confirm while suspended |
| Funder | Fund confirmed invoices | Fund twice, fund after maturity, or receive less than face value at repayment |
| Anyone | Repay on the buyer's behalf; mark an overdue invoice defaulted after the grace period | Mark it early, or change who gets paid |

Every state change calls `require_auth` on the party above. `each_step_is_signed_by_the_right_party`, `admin_calls_are_signed_by_the_admin` and `registration_needs_the_admin_and_acceptance_needs_the_buyer` check the exact signer of each call.

## Attacks considered

| Attack | Outcome | Test |
|---|---|---|
| Supplier invents a buyer wallet and confirms its own invoice | Refused: buyers need an admin registration and their own acceptance | `supplier_cannot_invent_a_buyer_wallet`, `registered_buyer_must_accept_before_being_invoiced` |
| Same invoice financed twice, on Kola or by re-issuing it | Refused while the first is live; the hash stays locked after funding and repayment | `same_document_cannot_back_two_live_invoices`, `document_stays_locked_after_funding_and_repayment` |
| Funding an invoice the buyer never confirmed, or one it rejected | Refused | `unconfirmed_invoice_cannot_be_funded`, `rejected_invoice_cannot_be_funded` |
| Second funder overwrites the first funder's claim | Refused | `invoice_cannot_be_funded_twice` |
| Supplier funds itself to fake volume | Refused | `supplier_cannot_fund_their_own_invoice` |
| Buyer confirms, gets funded against, then withdraws | Refused | `buyer_cannot_withdraw_a_confirmation` |
| Supplier cancels after taking the money | Refused | `supplier_cannot_cancel_after_funding` |
| Funding a debt that is already due | Refused | `matured_invoice_cannot_be_confirmed_or_funded` |
| Griefing a buyer with an early default | Refused until due date + grace | `default_waits_for_the_grace_period` |
| Admin freezes repayment to trap a funder | Not possible: pause and suspension leave repay, reject and cancel open | `pause_blocks_new_business_but_never_blocks_exits`, `suspended_buyer_blocks_new_business_but_can_still_repay` |
| Rounding pays out more than the funder sent | Not possible: amounts round down, and supplier + fee = price | `quote_rounds_down_in_favour_of_the_funder`, `happy_path_moves_money_exactly_as_quoted` |
| Amount overflow | Checked multiplication; oversized invoices are refused at creation, not at funding | `create_rejects_bad_input` |
| Paying off a default to erase it | The default stays on the record; the payment counts as late | `defaulted_invoice_can_still_be_repaid_and_counts_as_late` |

## Invariants under random use

[contracts/kola/src/test_invariants.rs](contracts/kola/src/test_invariants.rs) runs 40 random sequences of 80 calls. The calls are create, confirm, reject, cancel, fund, repay and mark defaulted, with time passing in between, from three suppliers, two verified buyers, one unregistered buyer and two funders. The test compares the contract against a model of the rules written separately from its code. After every step it checks that:

- each call succeeded exactly when the model says it should;
- the contract's token balance is zero;
- the total held by all parties is unchanged: no money is created or destroyed;
- every invoice's status and funder, every document lock and every buyer record match the model.

The test also counts how often each path succeeded, and fails if any was reached fewer than 20 times, so it can't pass by refusing everything. Planting any of three bugs makes it fail within a few steps: a reject that keeps the document locked, a fee paid to the supplier instead of the treasury, or a default left off the buyer's record.

## Trust assumptions

These are deliberate, and each would change before real money.

1. **The admin's KYB is honest.** The contract proves a buyer accepted the details the admin recorded, not that they are true. A dishonest admin could register a shell company. On mainnet this key belongs in a multisig held by the KYB provider.
2. **The admin can change the fee between confirmation and funding.** The fee is capped at 5% and published as a `config_updated` event, but a supplier who listed at one fee could be funded at another. A real launch should fix the fee on the invoice at creation.
3. **The admin can set any grace period.** A very long grace period would delay defaults being recorded; it can't stop repayment.
4. **The settlement token behaves.** Kola calls `transfer` on the token set at deploy. KUSD is a Stellar Asset Contract; a mainnet deployment would use the USDC SAC.
5. **The document hash proves which file, not what it says.** Anyone holding the file can check it against the chain (the app does this in the browser). Whether the goods were delivered is what the buyer's confirmation stands for.

## Known griefing paths

- **Invoice spam.** A supplier can issue many invoices to a verified buyer. They cost the supplier fees, can't be funded unless the buyer confirms, and the buyer can ignore them. Rejecting does add to the buyer's `rejected` count, so that count says as much about the suppliers invoicing a buyer as about the buyer. Repayments and defaults are the credit signal.
- **Hash squatting.** Someone who obtains a supplier's invoice file could register it first, against the same buyer. The buyer rejects that invoice, which frees the hash, and the real supplier registers it. The squatter can't be paid, because only the buyer confirms.

## Passkey accounts and the relay

[contracts/passkey-account](contracts/passkey-account/src/lib.rs) authorises a call only if all of these hold, checked in `__check_auth`:

| Check | Test |
|---|---|
| `clientDataJSON` is a `webauthn.get` response (not a registration) | `rejects_registration_responses` |
| Its challenge is this authorisation's payload, so a signature can't be reused for another call | `rejects_a_signature_made_for_another_authorisation` |
| The authenticator verified the user (biometric or PIN), not just presence | `requires_user_verification` |
| The P-256 signature covers the exact `authenticatorData` and `clientDataJSON` | `rejects_tampered_authenticator_data`, `rejects_tampered_client_data` |
| It was made by this account's key | `rejects_another_passkey` |
| It is the low-S form; the malleated twin is refused | `rejects_the_high_s_twin_of_a_valid_signature` |

Replay of a whole authorisation is prevented by Soroban itself: each carries a nonce and an expiry ledger.

The relay ([web/server/relay.ts](web/server/relay.ts)) holds a key that only pays fees. It refuses any call that isn't to the Kola contract, any authorisation that uses source-account credentials (which would make the relay's key the signer), and any authorisation by a non-contract address, and it caps the fee it will pay. Each refusal has a test in [web/server/relay.test.ts](web/server/relay.test.ts), which runs without a network. The worst a misbehaving client can do is spend the relay's testnet XLM on valid Kola calls. Rate limiting would be needed before mainnet.

On the browser side, passkeys are created with user verification required, as discoverable credentials bound to the site that made them, so a passkey made for Kola can't be used by another site. The app checks that the relay deployed the account at the address its own key determines. When signing in on a new device, it recovers the two possible public keys from the passkey's signature and accepts only the one whose account exists on-chain. Each authorisation is valid for about 60 ledgers (five minutes).

What a passkey account gives up: there is no recovery key. A lost passkey is a lost account, softened by passkeys that sync across a person's devices. A production version would add a second signer or a time-locked recovery.

## Storage lifetime

Invoices, profiles, records and document locks are persistent entries kept alive for 120 days and topped up whenever they are touched ([storage.rs](contracts/kola/src/storage.rs)). An entry that goes untouched longer is archived, not deleted, and restored on its next use. Entries owned by other contracts (the KUSD token, the passkey account code, KUSD balances of passkey accounts) are only topped up when used. `make lifetimes` lists every entry the live app needs with the days it has left, and prints the command that extends any under 30 days. On 21 December the KUSD token's own entry had 6 days left and was extended; after that, no entry had under 114.

## Dependencies

`npm audit` in `web/` reports advisories, all of them inside `@creit.tech/stellar-wallets-kit`. That package bundles SDKs for other chains' wallets (NEAR, Solana, WalletConnect) with pinned versions. Kola loads it only when someone clicks *Connect wallet*. It is not on the passkey path, and it is not in the code that builds, signs or relays Kola transactions. `npm audit fix --force` would downgrade the kit to a major version Kola doesn't support, so it isn't applied. The server functions have no dependencies with advisories.

If a wallet kit release fixes the pinned versions, upgrade it. A replacement for the kit that only talks to Stellar wallets would also remove these advisories.

## Reporting

Open an issue, or for anything sensitive, a private security advisory on this repository.
