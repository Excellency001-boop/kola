# Kola

**Buyer-confirmed invoice financing for African SMEs, settled in stablecoins on Stellar.**

A supplier registers an invoice against a verified buyer. The buyer confirms the debt on-chain. A funder pays the supplier early at a discount, and the buyer repays the funder at maturity, all through one Soroban contract that never holds funds.

> **Status: in development for Stellar Hacks: Full Orbit (Dec 14–29, 2026).**
> The contract is deployed on testnet and verified end to end. The web app is not built yet.
> Nothing below is claimed unless you can check it.

## Verify in 5 minutes

**1. The deployed contract** ([deployments/testnet.json](deployments/testnet.json))

| | |
|---|---|
| Kola contract | [`CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7`](https://stellar.expert/explorer/testnet/contract/CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7) |
| Deploy transaction | [`ee003216c1885a22…`](https://stellar.expert/explorer/testnet/tx/ee003216c1885a225d8d30aff98bee83fd3a698517789972d65b9ead16652616) |
| WASM SHA-256 | `113b3492e49ba0e38ee4faafa3dedae4b385a865857d5b4d7579029e4b4d3b13` |
| Verified buyer | Mainland Foods Ltd, a fictional demo company: [registered by the admin](https://stellar.expert/explorer/testnet/tx/2db3364c539746b49fe3a5bf0e91fbb89f12436a83ebfb22a102b313365c2042), [accepted by the buyer](https://stellar.expert/explorer/testnet/tx/8d9cc2f394e70ab7e4d852cf4030afe78400f03836ac2cc2c3e95f74d66e882a) |
| Settlement token | KUSD, a test dollar issued for Kola ([`CAJADFWD…`](https://stellar.expert/explorer/testnet/contract/CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM)). Not USDC; no value. |

Check that the deployed code is this repository's code:

```bash
make build
stellar contract fetch --network testnet \
  --id CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7 -o deployed.wasm
shasum -a 256 deployed.wasm target/wasm32v1-none/release/kola.wasm   # same hash twice
```

**2. A recorded run of every path** ([deployments/demo-run.md](deployments/demo-run.md))

Every lifecycle step as a real testnet transaction: buyer onboarding, an invoice financed and repaid on time, a dispute, a default followed by a late repayment, and each fraud guard refusing what it should.

**3. Produce your own evidence**

```bash
make demo
```

This creates fresh testnet accounts, a fresh test dollar and a fresh Kola contract, runs every path above and prints each transaction hash. Nothing is reused, so the hashes are yours. It takes about 5–10 minutes, mostly waiting on testnet and friendbot. To show a default in one sitting, the demo contract uses a 20-second grace period instead of 7 days.

## What the contract enforces

- **Verified buyers only.** An invoice can only name a buyer in Kola's registry. Getting in takes two signatures: the admin records the company's name, registration number and country, then the company accepts from its own address, proving it holds the key. A supplier cannot make up a buyer wallet and confirm its own invoice.
- **The buyer confirms the debt.** Only the buyer named on an invoice can confirm it, and only confirmed invoices can be funded. Once confirmed, the buyer cannot take it back.
- **No double financing.** An invoice is identified by the SHA-256 of its document. One document can back only one live invoice. The document itself never goes on-chain.
- **No custody.** Every payment goes straight from payer to payee inside the transaction. The contract's balance is always zero.
- **A buyer credit record.** On-time repayments, late repayments, defaults and rejections are counted on-chain for every buyer. A default stays on the record even if paid later.
- **Exits never pause.** The admin can pause new business or suspend a buyer, but never block repayment, rejection or cancellation.
- **No upgrades.** The deployed code cannot be changed. A new version is a new contract.

### What it does not prove

- That the company details the admin registered are true. That check (KYB against a company registry such as Nigeria's CAC) happens off-chain, as in any factoring programme. The contract records who vouched, when, and that the company accepted.
- That goods were delivered. The buyer's confirmation stands in for that: once it confirms, it owes the face value, and it cannot withdraw the confirmation.
- Legal enforceability. Kola records an on-chain acknowledgement of debt; turning that into a claim a court accepts is work for a real launch.

## Lifecycle

Buyer onboarding:

```text
register_buyer (admin) ─► Pending ─accept_registration (buyer)─► Verified ─suspend_buyer─► Suspended
```

Invoices:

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
make test    # 34 unit tests
make lint    # rustfmt + clippy, warnings are errors
make build   # optimised contract WASM (needs stellar-cli: soroban-sdk 30 builds only through it)
make demo    # full lifecycle on testnet, see above
```

## Repository layout

```text
contracts/kola/src/
  lib.rs      contract entry points and pricing
  types.rs    Invoice, Status, BuyerProfile, BuyerRecord, Config, FundingQuote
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
