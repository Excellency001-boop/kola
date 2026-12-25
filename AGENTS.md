# Working on Kola

Kola is buyer-confirmed invoice financing on Stellar: a Soroban contract in `contracts/kola`, a passkey smart account in `contracts/passkey-account`, and a React app in `web/` that talks to the contract over Stellar RPC. The README explains the product and how to check it on testnet.

## Run and check

```bash
make run          # web app on http://localhost:5173 against the live testnet contract, no keys needed
make test         # 46 contract tests (Rust), including randomised invariant checks
make lint         # rustfmt + clippy, warnings are errors
make build        # contract WASM; needs stellar-cli 30+
make web-check    # web lint, typecheck, tests and production build
make lifetimes    # days left before each testnet entry the live app needs is archived (read-only)
make history      # rebuild web/src/contract/history.json, the archive of contract events
```

## Where things are

- `contracts/kola/src/lib.rs`: entry points and pricing. `test.rs` covers each rule and attack listed in `SECURITY.md`.
- `web/src/contract/`: the only web code that talks to the chain (reads, writes, events, error names).
- `web/server/`: the two server actions, the testnet sandbox desk and the passkey fee relay. `web/api/` wraps them as Vercel functions.
- `deployments/testnet.json`: every deployed ID and hash. `docs/testnet-reset.md`: how to redeploy after a testnet reset, and how to keep entries from being archived.

## Rules

- No secrets in the repository. Testnet keys live in `web/.env.local` (gitignored) and in the deployment's environment.
- The contract holds no funds and cannot be upgraded. Keep it that way: payments go payer to payee inside each call.
- Every claim in the README must be checkable on-chain or by running the code.
