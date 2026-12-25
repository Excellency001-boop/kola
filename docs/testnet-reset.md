# If Stellar testnet is reset

Testnet is wiped two to four times a year, with at least two weeks' notice on the [Stellar networks page](https://developers.stellar.org/docs/networks). A reset deletes every account and contract, so the live app would show an empty, unreachable contract. This is the way back. It needs the `kola-*` identities in the operator's local `stellar keys` store, which are not in this repository.

What survives and what changes:

| | After a reset |
|---|---|
| Identity keys (admin, issuer, treasury, relayer, demo parties) | Same keys, same addresses, but the accounts must be funded again |
| KUSD token contract | **Same address**: it is derived from `KUSD:<issuer>`, so `stellar contract id asset` returns `CAJADFWD…` again |
| Passkey account WASM | Same hash once uploaded again |
| Kola contract | **New address**. This is the only identifier that changes |
| Passkey accounts and invoices | Gone; they have to be created again |

The app and both server functions read the contract from one variable, `VITE_KOLA_CONTRACT_ID`, with the current ID as the default.

## Steps

```bash
export STELLAR_NETWORK=testnet
for k in admin issuer treasury relayer supplier buyer funder; do stellar keys fund kola-$k; done

# 1. The test dollar (same contract address as before) and its trustlines
ASSET="KUSD:$(stellar keys address kola-issuer)"
stellar contract asset deploy --asset "$ASSET" --source kola-issuer
for k in treasury supplier buyer funder; do stellar tx new change-trust --source kola-$k --line "$ASSET"; done
TOKEN="$(stellar contract id asset --asset "$ASSET")"
for k in buyer funder; do
  stellar contract invoke --id "$TOKEN" --source kola-issuer -- mint --to "$(stellar keys address kola-$k)" --amount 1000000000000
done

# 2. Kola, from this repository's code (check the WASM hash matches deployments/testnet.json)
make build
KOLA="$(stellar contract deploy --wasm target/wasm32v1-none/release/kola.wasm --source kola-admin -- \
  --admin "$(stellar keys address kola-admin)" --token "$TOKEN" \
  --treasury "$(stellar keys address kola-treasury)" --fee_bps 50 --grace_period 604800)"
echo "$KOLA"

# 3. The passkey account code, uploaded by the relay that deploys the accounts
stellar contract upload --wasm target/wasm32v1-none/release/passkey_account.wasm --source kola-relayer

# 4. The demo buyer: registered by the admin, accepted from its own key
stellar contract invoke --id "$KOLA" --source kola-admin -- register_buyer \
  --buyer "$(stellar keys address kola-buyer)" --name "Mainland Foods Ltd" --registration_id "RC 0000000 (demo)" --country NG
stellar contract invoke --id "$KOLA" --source kola-buyer -- accept_registration --buyer "$(stellar keys address kola-buyer)"
```

Then:

1. Put the new ID, deploy hashes and buyer transactions in `deployments/testnet.json`, and change the default ID in `web/src/config.ts` and `web/server/shared.ts`.
2. Set `VITE_KOLA_CONTRACT_ID` on Vercel (production and preview) and redeploy.
3. Run `make seed` to put the demo book back. It writes `deployments/testnet-seed.md`.
4. Run `cd web && npm run e2e:passkey-ui -- --base https://kola-brown.vercel.app --out ../deployments/passkey-ui-run.md` and check the live app end to end.
5. Replace the old contract ID in the README, and move the old one to `superseded` in `deployments/testnet.json` with the reason "testnet reset".

The earlier transaction hashes in the README and the `deployments/` records will no longer resolve on explorers after a reset. Say so in the README rather than deleting them: they are the record of what ran before.

## Before a demo or a judging period: keep entries alive

A reset is rare; archiving is routine. Soroban archives any entry whose time to live runs out. Kola tops up its own entries whenever it touches them, but the KUSD token, the passkey account code and the KUSD balances of quiet accounts are only topped up when used. An archived entry is restored automatically by the next transaction that needs it, at extra cost, but reads in the app may fail until then.

```bash
make lifetimes     # read-only; exits 1 if any entry has under 30 days left
```

It checks the Kola contract and code, the KUSD token, the passkey account code, every invoice and its document lock, the record and profile of every registered buyer, and the instance and KUSD balance of every passkey account named on an invoice. For each entry under the threshold it prints the `stellar contract extend` command to run. Any funded key can pay for the extension. Extending changes no data and needs no permission from the entry's owner.

## Keep the event history

Stellar RPC keeps contract events for about seven days. The app merges those with `web/src/contract/history.json`, so run this after new activity on the public contract and commit the result:

```bash
make history
```

The archive names the contract it belongs to, and the app ignores it for any other contract ID. After a redeploy, change the ID in `web/scripts/history.mjs` before running it.
