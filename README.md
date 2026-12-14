# Kola

**Buyer-confirmed invoice financing for African SMEs, settled in stablecoins on Stellar.**

A supplier registers an invoice. The buyer who owes it confirms the debt on-chain. A funder pays the supplier early at a discount, and the buyer repays the funder at maturity, all through one Soroban contract that never holds funds.

> **Status: in development for Stellar Hacks: Full Orbit (Dec 14–29, 2026).**
> The contract and its tests are done. It is not deployed yet, and there is no web app yet.
> This README will gain contract IDs, transaction hashes and a live link as each piece ships.
> Nothing below is claimed until it can be checked.

## What the contract enforces

- **No fake invoices.** Only the buyer named on an invoice can confirm it, and only confirmed invoices can be funded.
- **No double financing.** An invoice is identified by the SHA-256 of its document. One document can back only one live invoice.
- **No custody.** Every payment goes straight from payer to payee inside the transaction. The contract's balance is always zero.
- **A buyer credit record.** On-time repayments, late repayments, defaults and rejections are counted on-chain for every buyer.
- **Exits never pause.** The admin can pause new invoices and funding, but never repayment, rejection or cancellation.

## Lifecycle

```text
Issued ─confirm─► Confirmed ─fund─► Funded ─repay─► Repaid
  │                  │                │
  └─reject─► Rejected └─cancel─► Cancelled
                                      └─(due + grace)─► Defaulted ─repay─► Repaid
```

Worked example: a $10,000 invoice due in 60 days at a 97% ask, with a 0.5% protocol fee.
The funder pays $9,700. The supplier receives $9,650 at once and the treasury $50.
At maturity the buyer pays $10,000 to the funder: 3.1% in 60 days, about 19% a year.

## Run the tests

Requires [Rust](https://rustup.rs) (the pinned version installs automatically) and, for the WASM build, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli).

```bash
make test    # 27 unit tests
make lint    # rustfmt + clippy, warnings are errors
make build   # optimised contract WASM
```

## Repository layout

```text
contracts/kola/src/
  lib.rs      contract entry points and pricing
  types.rs    Invoice, Status, BuyerRecord, Config, FundingQuote
  storage.rs  every storage key and TTL rule
  events.rs   one event per state change
  errors.rs   stable error codes
  test.rs     unit tests
```

## Stack

Rust 1.100.1 · soroban-sdk 30.0.0 · stellar-cli 30.0.1

## License

MIT
