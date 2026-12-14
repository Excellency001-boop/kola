# Kola

**Buyer-confirmed invoice financing for African SMEs, settled in stablecoins on Stellar.**

A supplier registers an invoice. The buyer who owes it confirms the debt on-chain. A funder pays the supplier early at a discount, and the buyer repays the funder at maturity, all through one Soroban contract that never holds funds.

> **Status: in development for Stellar Hacks: Full Orbit (Dec 14–29, 2026).**
> The contract is deployed on testnet and verified end to end. The web app is not built yet.
> Nothing below is claimed unless you can check it.

## Verify in 5 minutes

**1. The deployed contract** ([deployments/testnet.json](deployments/testnet.json))

| | |
|---|---|
| Kola contract | [`CC7TK5XNXXOKSUTG3GLWU5B32YIGNIYNISM6OV4FNSUT6HUAKYKZ4ARG`](https://stellar.expert/explorer/testnet/contract/CC7TK5XNXXOKSUTG3GLWU5B32YIGNIYNISM6OV4FNSUT6HUAKYKZ4ARG) |
| Deploy transaction | [`afe35cfc389d7b2b…`](https://stellar.expert/explorer/testnet/tx/afe35cfc389d7b2bb9148ca87ad329a9f0d7f5f42a4c1d173efabcc9ca8f0b15) |
| WASM SHA-256 | `a06ea37d1e78066dda3d0f820e41dc65a7731a513a257117a7489bcf57de8d8c` |
| Settlement token | KUSD, a test dollar issued for Kola ([`CAJADFWD…`](https://stellar.expert/explorer/testnet/contract/CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM)). Not USDC; no value. |

Check that the deployed code is this repository's code:

```bash
make build
stellar contract fetch --network testnet \
  --id CC7TK5XNXXOKSUTG3GLWU5B32YIGNIYNISM6OV4FNSUT6HUAKYKZ4ARG -o deployed.wasm
shasum -a 256 deployed.wasm target/wasm32v1-none/release/kola.wasm   # same hash twice
```

**2. A recorded run of every path** ([deployments/demo-run.md](deployments/demo-run.md))

Every lifecycle step as a real testnet transaction: an invoice financed and repaid on time, a dispute, a default followed by a late repayment, and each fraud guard refusing what it should.

**3. Produce your own evidence**

```bash
make demo
```

This creates fresh testnet accounts, a fresh test dollar and a fresh Kola contract, runs every path above and prints each transaction hash. Nothing is reused, so the hashes are yours. It takes about 5–10 minutes, mostly waiting on testnet and friendbot. To show a default in one sitting, the demo contract uses a 20-second grace period instead of 7 days.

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

## Run it yourself

Requires [Rust](https://rustup.rs) (the pinned version installs automatically) and [stellar-cli 30+](https://developers.stellar.org/docs/tools/cli).

```bash
make test    # 27 unit tests
make lint    # rustfmt + clippy, warnings are errors
make build   # optimised contract WASM (needs stellar-cli: soroban-sdk 30 builds only through it)
make demo    # full lifecycle on testnet, see above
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
scripts/demo.sh        end-to-end run on testnet
demo/invoices/         sample invoices (fictional companies) hashed by the demo
deployments/           deployed contract IDs and a recorded demo run
```

## Stack

Rust 1.100.1 · soroban-sdk 30.0.0 · stellar-cli 30.0.1

## License

MIT
