# Kola

**Buyer-confirmed invoice financing for African SMEs, settled in stablecoins on Stellar.**

African suppliers wait 60 to 120 days to be paid by the large companies they sell to, and factoring, the product built for that wait, barely reaches them: Africa was about 1.3% of world factoring volume in 2023, most of it in South Africa. [Why Kola, and for whom](docs/market.md) sets out the market with sources.

A supplier registers an invoice against a verified buyer. The buyer confirms the debt on-chain. A funder pays the supplier early at a discount, and the buyer repays the funder at maturity, all through one Soroban contract that never holds funds.

**What sets Kola apart is two public records that anyone can read without an account and without trusting Kola:**

1. **A double-financing check for every lender.** Selling the same invoice to two financiers is a well-known factoring fraud. Kola's contract locks each invoice document's SHA-256 as soon as an invoice is issued against it, and releases it only if that invoice is cancelled or rejected before funding. Any bank or lender can ask whether a document is already pledged: on the [verify page](https://kola-brown.vercel.app/verify) by dropping the file, or with one read-only CLI call. The document itself never leaves their machine ([how](#check-any-invoice-for-double-financing)).
2. **Trade credit that travels with the buyer.** Every confirmation, on-time repayment, late repayment and default is written to the buyer's record by the contract alone, and a default stays on it even after a late payment. A funder that has never met the buyer can price it from that record, and so can any other lender reading the same contract ([how](#buyer-records-trade-credit-anyone-can-check)).

> **Built for Stellar Hacks: Full Orbit (Dec 14–29, 2026).**
> The contract is deployed on testnet and verified end to end.
> **Live app: [kola-brown.vercel.app](https://kola-brown.vercel.app)** (testnet).
> Nothing below is claimed unless you can check it.

**Three minutes in the live app**

1. **Open an account with a passkey.** Type a company name and confirm with your fingerprint or face. You get a Stellar account with no wallet, no seed phrase and no XLM ([how](#passkey-accounts-no-wallet-no-seed-phrase-no-xlm)).
2. **Play every role.** The *Test accounts* tab creates a supplier, a buyer and a funder in your browser. Issue an invoice, confirm it as the buyer, fund it, repay it. Every step is a testnet transaction with an explorer link.
3. **Check an invoice for double financing.** On [/verify](https://kola-brown.vercel.app/verify), try a sample: the contract says it was already financed ([how](#check-any-invoice-for-double-financing)).
4. **Read a buyer's credit record.** [Mainland Foods](https://kola-brown.vercel.app/buyers/GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y) shows its payment record, which only the contract writes ([how](#buyer-records-trade-credit-anyone-can-check)).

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

**2. Use the app on the live contract**: [kola-brown.vercel.app](https://kola-brown.vercel.app), or run it locally from [web/](web/):

```bash
cd web && npm ci && npm run dev     # http://localhost:5173
```

It reads everything straight from the contract over Stellar RPC: invoices from contract storage, history from contract events. There is no backend database. Stellar RPC drops events after about seven days, so older ones ship with the app in [history.json](web/src/contract/history.json), each with its transaction hash. [web/scripts/history.mjs](web/scripts/history.mjs) rebuilds that file from public indexes and stops if any event differs from the RPC's copy (`make history`). It opens on a seeded book of real invoices ([deployments/testnet-seed.md](deployments/testnet-seed.md)). Open any invoice and drop the matching file from [demo/invoices/](demo/invoices/) into "Check a copy": its SHA-256 matches the on-chain hash. Inside the app, ⌘K (Ctrl K) jumps to any invoice by number, company, amount or document hash.

With any Stellar wallet (Varial, formerly Freighter; xBull; Lobstr…) on testnet you can fund confirmed invoices and issue your own. **Try the whole flow yourself** creates a supplier, buyer and funder in your browser and runs all three parts with real transactions. That needs the sandbox desk (below), which holds the admin and test-dollar keys server-side. A local `npm run dev` with no keys uses the public desk, so it works from a fresh clone.

**3. A recorded run of every path** ([deployments/demo-run.md](deployments/demo-run.md))

Every lifecycle step as a real testnet transaction: buyer onboarding, an invoice financed and repaid on time, a dispute, a default followed by a late repayment, and each fraud guard refusing what it should.

**4. Produce your own evidence**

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

[SECURITY.md](SECURITY.md) lists who can do what, the attacks considered with the test that covers each, and the trust assumptions that would change before real money.

### What it does not prove

- That the company details the admin registered are true. That check (KYB against a company registry such as Nigeria's CAC) happens off-chain, as in any factoring programme. The contract records who vouched, when, and that the company accepted.
- That goods were delivered. The buyer's confirmation stands in for that: once it confirms, it owes the face value, and it cannot withdraw the confirmation.
- Legal enforceability. Kola records an on-chain acknowledgement of debt; turning that into a claim a court accepts is work for a real launch.

## Check any invoice for double financing

The oldest fraud in factoring is getting one invoice financed twice. Kola's contract refuses a second invoice with the same document hash (error 14, `DuplicateDocument`), and that lock is public. So anyone, a bank, a lender or an auditor, can check a document on **[/verify](https://kola-brown.vercel.app/verify)** with no account:

1. The browser hashes the file with SHA-256. The file never leaves the device.
2. The page calls the contract's `invoice_for_doc` over Stellar RPC as a simulated read (no transaction, no fee) and shows the answer. It says either *not on Kola*, or which invoice holds the lock and its status (pledged, financed, or settled), or that an earlier invoice was rejected or withdrawn and released the lock.
3. Each result has a shareable link, and shows the ledger it was read at and the CLI command that returns the same answer.

Try it with the [repaid sample invoice](https://kola-brown.vercel.app/verify?h=a8b52794f01b66c0fae36456ead71b773832a8274771db5a429d05df2eacefd4) ([demo/invoices/INV-2026-0119.txt](demo/invoices/INV-2026-0119.txt)), or from a terminal:

```bash
stellar contract invoke --network testnet --send no \
  --id CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7 \
  --source-account GDIUTGECIL7DZJW6VUBNYEJTTIHTKWMBR7FPBJG2ZWQSVAKZFUVIPQJT \
  -- invoice_for_doc --doc_hash a8b52794f01b66c0fae36456ead71b773832a8274771db5a429d05df2eacefd4
# 2   (invoice KL-0002 holds the lock)
```

`--send no` only simulates, so any public address works as the source.

## Buyer records: trade credit anyone can check

Every buyer on Kola carries a payment record that only the contract writes: confirmations, rejections, repayments on time or late, and defaults. No function edits it, and a default stays even after a late repayment. The record is a by-product of normal use: a buyer builds a payment history any lender can read just by confirming and paying its invoices through Kola.

**[/buyers](https://kola-brown.vercel.app/buyers)** lists every buyer the contract has a profile for, ordered by track record. Each buyer's page (for example [Mainland Foods Ltd](https://kola-brown.vercel.app/buyers/GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y), the fictional seeded buyer) shows:

- the share paid by the due date, the median days early or late, the volume repaid and what is owed to funders now;
- a chart of each payment against its due date, with the same data as a table;
- the two signatures behind the identity: registered by Kola, accepted from the buyer's own address;
- the CLI command that returns the same record:

```bash
stellar contract invoke --network testnet --send no \
  --id CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7 \
  --source-account GDIUTGECIL7DZJW6VUBNYEJTTIHTKWMBR7FPBJG2ZWQSVAKZFUVIPQJT \
  -- buyer_record --buyer GAF3BINMNKTFZFXFQLPPN2XL7WCKXIMIPYA5OQOGMCZG7FREIQOVUR4Y
# {"confirmed":5,"defaulted":0,"rejected":1,"repaid_late":0,"repaid_on_time":2,"volume_repaid":"155000000000"}
```

**A buyer with a mixed record.** [Harbour Cement Ltd](https://kola-brown.vercel.app/buyers/GCSJWXKVS5TAZ3RCD532P6ADCNQE7MM7MHAA7MC3DBE5GPTVELXMZI3F), another fictional buyer, shows what a funder sees when a buyer pays late. It has two repayments on time, two late, and one funded invoice past due and unpaid. That last one becomes a default on the record if it is still unpaid when the contract's 7-day grace period ends, on 27 December. These are real transactions, but the terms are staged: the invoices were given 25-minute terms so late payment could happen within the hackathon. Each document says so, and every transaction is listed in [deployments/testnet-credit-seed.md](deployments/testnet-credit-seed.md), made by [scripts/seed-credit.sh](scripts/seed-credit.sh).

The funder screen puts the two records side by side. An open Harbour invoice on normal 60-day terms asks 93% of face value, against 96.5 to 98% for Mainland Foods, so it shows a much higher yield. Next to it, the panel states the record in words, including any invoice that is past due right now, before it can become a default.

Payment timing comes from each invoice's due date and the ledger time of its repayment, both in contract storage. The rules are tested in [web/src/lib/credit.test.ts](web/src/lib/credit.test.ts).

## Passkey accounts: no wallet, no seed phrase, no XLM

A supplier in Lagos shouldn't need a browser extension, a 24-word phrase or a balance of XLM to get paid. On Kola any party can be a **passkey account**: a small contract ([contracts/passkey-account](contracts/passkey-account/src/lib.rs)) controlled by the passkey on their phone or laptop and unlocked by a fingerprint or face. Kola doesn't know or care: `require_auth()` works the same for a passkey account as for any wallet.

- **On-chain check.** The account's `__check_auth` verifies the WebAuthn response itself: the passkey signed this exact authorisation (the Soroban payload is the WebAuthn challenge), the user was verified, and the P-256 signature is valid, using Stellar's native `secp256r1` verification.
- **Someone else pays the fee.** A relay ([web/server/relay.ts](web/server/relay.ts)) submits each call and pays its fee. It only relays calls to Kola, and only authorisations signed by the accounts themselves, so its key can't be made to act for anyone.
- **The address follows from the key.** Each account is deployed at an address derived from its public key, so nobody can claim it with another key. It also means a new phone needs nothing stored: signing in once with a synced passkey is enough to recover the public key from the signature and find the account on-chain.

**In the app:** on the landing page, *Open an account with a passkey* takes a company name, one fingerprint or face prompt, and one transaction the relay pays for. After that, every action (accept a registration, issue, confirm, fund, repay) is one passkey prompt. A passkey account holds KUSD in the token contract itself, so it needs no trustline either; on testnet the sidebar offers test KUSD.

**Recorded run** ([deployments/passkey-run.md](deployments/passkey-run.md)): three passkey accounts take an invoice through registration, issue, confirmation, funding and repayment on testnet, and two attacks are refused: a different passkey signing as the buyer (rejected on-chain), and a request to move KUSD outside Kola (rejected by the relay).

Two ways to run it yourself, each with new accounts and new hashes. Start the app first (`cd web && npm run dev`), then in another terminal:

```bash
cd web && npm run e2e:passkey       # the protocol: software passkeys, relay, contract
```

```bash
cd web && npm run e2e:passkey-ui    # the app: your Chrome, real WebAuthn passkeys
```

The second drives the real app in the Chrome installed on your machine, using Chrome's virtual authenticator, which creates real passkeys and returns real WebAuthn signatures. Three devices open accounts from the landing page and take an invoice to repayment through the UI. Then a fourth device that holds only the buyer's synced passkey signs in and finds the buyer's account. Its run on the live site is recorded in [deployments/passkey-ui-run.md](deployments/passkey-ui-run.md).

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

## How it fits together

There is no Kola server and no database. The browser reads the contract over Stellar RPC and each party signs its own transactions. The one server piece, the sandbox desk, exists only so a single person can play every role on testnet.

```mermaid
flowchart TB
  subgraph Browser["Browser (web/)"]
    UI["Supplier · Buyer · Funder screens"]
    Hash["SHA-256 of the invoice file<br/>(computed locally, never uploaded)"]
  end
  Wallet["Wallet<br/>Varial, xBull, Lobstr…<br/>or in-browser test keys"]
  RPC["Stellar RPC"]
  Horizon["Horizon<br/>balances, trustlines"]
  subgraph Chain["Stellar testnet"]
    Kola["Kola contract<br/>invoices, registry, records"]
    KUSD["KUSD token<br/>(Stellar Asset Contract)"]
  end
  Desk["Sandbox desk<br/>Vercel function<br/>admin + issuer keys"]

  UI -- "getLedgerEntries: all invoices in one call<br/>getEvents: last 7 days of history" --> RPC
  UI -- "simulate, then send" --> RPC
  Hash --> UI
  UI <-- "sign" --> Wallet
  UI --> Horizon
  RPC --> Kola
  Kola -- "transfer, payer → payee" --> KUSD
  UI -. "testnet only:<br/>register a test buyer, send test KUSD" .-> Desk
  Desk -. "register_buyer, payment" .-> RPC
```

Where the money goes. The contract moves it directly between the parties inside each call and never holds a balance:

```mermaid
sequenceDiagram
  participant S as Supplier
  participant B as Buyer
  participant K as Kola contract
  participant F as Funder
  participant T as Treasury
  S->>K: create_invoice(buyer, 10,000, ask 97%, due, doc hash)
  B->>K: confirm(id)
  F->>K: fund(id)
  K-->>S: 9,650 from funder (price 9,700 − fee 50)
  K-->>T: 50 from funder
  Note over K: invoice Funded, funder holds the claim
  B->>K: repay(id) on or before the due date
  K-->>F: 10,000 from buyer
  Note over K: buyer record: +1 repaid on time
```

## Unfinished or mocked

Kola runs on testnet and every step above is real, but it is not a business yet. What is stood in or missing:

- **The money is a test dollar.** KUSD is a Stellar asset issued for Kola on testnet, not USDC, and has no value. The token is a constructor argument, so a mainnet deployment would name USDC instead.
- **The companies are fictional.** Mainland Foods Ltd and Adeyemi Packaging are demo companies, and the seeded invoices in [demo/invoices/](demo/invoices/) are made up. No real business has used Kola yet.
- **Buyer checks are manual.** The contract records that the admin vouched for a buyer and that the buyer accepted, but the company-registry check (KYB) behind that is not built. On testnet the sandbox desk registers test buyers on request, marked "(sandbox)".
- **No cash in or out.** There is no bank on-ramp or off-ramp; a supplier would need one to turn stablecoins into naira or cedis.
- **No legal wrapper.** The buyer's on-chain confirmation is not yet a claim a court would enforce.
- **Late payment on the public contract is staged.** Harbour Cement's late repayments are real transactions, but its invoices had 25-minute terms so they could fall due during the hackathon. Its unpaid invoice shows as overdue until the 7-day grace period ends on 27 December, and only then can it be recorded as a default. The recorded run in [deployments/demo-run.md](deployments/demo-run.md) shows a default and a late repayment on a demo contract with a 20-second grace period.
- **Not audited.** The contract has 46 tests, including randomised invariant checks, and a written threat model ([SECURITY.md](SECURITY.md)), but no external audit.

## How to run

**One command** starts the app against the live testnet contract. It needs Node 20+ and nothing else: no keys, no wallet, no environment variables.

```bash
make run           # installs once, then serves http://localhost:5173
```

Open it and pick *Test accounts* to play all three roles, or open an account with a passkey. Without keys of its own, a local run sends the two server actions (test-buyer registration and test dollars, plus passkey fee-paying) to the public deployment, so a fresh clone works end to end.

Environment variables are all optional ([`web/.env.example`](web/.env.example)):

| Variable | What it changes |
|---|---|
| `VITE_KOLA_CONTRACT_ID` | Point the app at another Kola contract, for example one from `make demo` |
| `VITE_RPC_URL` | Use another Stellar RPC endpoint |
| `KOLA_ADMIN_SECRET`, `KOLA_ISSUER_SECRET`, `KOLA_RELAYER_SECRET` | Run the sandbox desk and passkey relay locally with your own testnet keys instead of the public deployment's |
| `KOLA_SANDBOX_UPSTREAM` | Forward desk and relay requests to a different deployment |

The contracts need [Rust](https://rustup.rs) (the pinned version installs automatically) and [stellar-cli 30+](https://developers.stellar.org/docs/tools/cli).

```bash
make test    # 46 tests: Kola, its invariants under random use, and the passkey account
make lint    # rustfmt + clippy, warnings are errors
make build   # optimised contract WASM (needs stellar-cli: soroban-sdk 30 builds only through it)
make demo    # full lifecycle on testnet, see above
```

The web app needs Node 20+:

```bash
cd web
npm ci
npm run dev        # app on http://localhost:5173 (same as make run)
npm test           # pricing maths against the contract's numbers, passkey signing, credit records, and what the relay refuses
npm run lint       # eslint, typescript strict
npm run build      # production bundle
```

The live app deploys from `main` through Vercel's GitHub integration (project root: `web/`).

### The sandbox desk

On Kola only the admin can register a buyer, after checking the company off-chain, and only the issuer can create test dollars. So that one person can play every role on testnet, [`web/server/sandbox.ts`](web/server/sandbox.ts) does those two things on request. It registers test buyers with a `SANDBOX-` registration ID and a "(sandbox)" name, and sends 25,000 KUSD to accounts holding under 10,000. The buyer still accepts its registration from its own key, so the two-signature model is unchanged. The desk runs as a Vercel function in production and inside `npm run dev` locally. It reads `KOLA_ADMIN_SECRET` and `KOLA_ISSUER_SECRET` from the environment (see [`web/.env.example`](web/.env.example)). Without them, `npm run dev` forwards desk requests to the public deployment's desk, which works for the public contract; point it elsewhere with `KOLA_SANDBOX_UPSTREAM`.

## Repository layout

```text
contracts/kola/src/
  lib.rs      contract entry points and pricing
  types.rs    Invoice, Status, BuyerProfile, BuyerRecord, Config, FundingQuote
  storage.rs  every storage key and TTL rule
  events.rs   one event per state change
  errors.rs   stable error codes
  test.rs     unit tests
contracts/passkey-account/src/
  lib.rs      an account controlled by one WebAuthn passkey
  test.rs     real P-256 signatures in browser format, and each way they can be wrong
scripts/demo.sh        end-to-end run on testnet with a fresh contract
scripts/seed-testnet.sh  the seeded book on the public contract
demo/invoices/         sample invoices (fictional companies); their hashes are on-chain
deployments/           deployed contract IDs, the seed and a recorded demo run
docs/market.md         the market case, with sources
docs/testnet-reset.md  how to bring the deployment back after a testnet reset, and keep entries alive
AGENTS.md              build, test and layout notes for coding agents
web/src/
  contract/   the only code that talks to the chain: reads, writes, events, errors
  data/       queries over contract state (polling, no backend)
  wallet/     wallet kit and in-browser test accounts
  screens/    supplier, buyer, funder, invoice document, activity, document check,
              buyer records
  ui/ styles/ components and the design system (IBM Plex, no UI framework),
              the live event tape, the ⌘K command menu, the payment-timing chart
web/server/sandbox.ts  testnet-only onboarding desk (see above)
web/server/relay.ts    fee-paying relay for passkey accounts
web/src/passkey/       passkey ↔ Soroban authorisation, shared by browser, relay and script
web/scripts/history.mjs     archives contract events before the RPC drops them
web/scripts/lifetimes.mjs   days left before each on-chain entry is archived
web/scripts/passkey-e2e.ts  the passkey lifecycle on testnet
web/scripts/passkey-ui.mjs  the same through the app, with Chrome's virtual passkeys
```

## Stack

Contract: Rust 1.100.1 · soroban-sdk 30.0.0 · stellar-cli 30.0.1
Web: React 19 · TypeScript (strict) · Vite · TanStack Query · @stellar/stellar-sdk 16 with bindings generated from the deployed contract · Stellar Wallets Kit

## License

MIT
