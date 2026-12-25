// Reports how long each testnet entry the live app depends on stays live.
//
// Soroban archives an entry whose time to live runs out. The Kola contract
// tops up its own entries whenever it touches them, but entries owned by other
// contracts (the KUSD token, the passkey account code, balances of accounts
// that have gone quiet) are only topped up when used. Run this before a demo or
// a judging period; anything under the threshold is printed with the command
// that extends it ($SOURCE is any funded key: extending needs no permission
// from the entry's owner). Read-only: it sends no transaction.
//
//   cd web && node scripts/lifetimes.mjs [min-days]     (default 30)

import fs from "node:fs";
import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

const RPC = process.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org";
const KOLA = process.env.VITE_KOLA_CONTRACT_ID ?? "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";
const KUSD = "CAJADFWDUHVUVMSE4MJHSRNTTBXCRAHXYSECN5GLCAWLREFPJFBWFYGM";
const KOLA_WASM = "113b3492e49ba0e38ee4faafa3dedae4b385a865857d5b4d7579029e4b4d3b13";
const PASSKEY_WASM = "84db29f9d6d66f4e06dc382c724fbc5d1b8f9bbb84106ef23f16554f70ed95c9";
const SECONDS_PER_LEDGER = 5;
const minDays = Number(process.argv[2] ?? 30);

const server = new rpc.Server(RPC);
const sym = (s) => xdr.ScVal.scvSymbol(s);
const vec = (...v) => xdr.ScVal.scvVec(v);
const data = (contract, key) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
const instance = (contract) => data(contract, xdr.ScVal.scvLedgerKeyContractInstance());
const code = (hash) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
const balance = (holder) => data(KUSD, vec(sym("Balance"), new Address(holder).toScVal()));

async function fetchAll(keys) {
  const found = new Map();
  for (let i = 0; i < keys.length; i += 100) {
    const { entries } = await server.getLedgerEntries(...keys.slice(i, i + 100));
    for (const e of entries) found.set(e.key.toXDR("base64"), e);
  }
  return found;
}

// 1. Fixed entries, then every invoice the contract has stored.
const checks = [
  ["Kola contract instance", instance(KOLA), `--id ${KOLA}`],
  ["Kola contract code", code(KOLA_WASM), `--wasm-hash ${KOLA_WASM}`],
  ["KUSD token instance", instance(KUSD), `--id ${KUSD}`],
  ["Passkey account code", code(PASSKEY_WASM), `--wasm-hash ${PASSKEY_WASM}`],
];
const invoiceKeys = [];
for (let id = 1; ; id += 100) {
  const batch = Array.from({ length: 100 }, (_, k) => data(KOLA, vec(sym("Invoice"), xdr.ScVal.scvU64(new xdr.Uint64(id + k)))));
  const found = await fetchAll(batch);
  const live = batch.filter((k) => found.has(k.toXDR("base64")));
  invoiceKeys.push(...live.map((k) => [k, found.get(k.toXDR("base64"))]));
  if (live.length < 100) break;
}

// 2. Every document lock, every buyer in the registry or on an invoice, and for
//    passkey (contract) accounts their instance and KUSD balance.
const history = JSON.parse(fs.readFileSync(new URL("../src/contract/history.json", import.meta.url), "utf8"));
const native = (v) => scValToNative(xdr.ScVal.fromXDR(v, "base64"));
const buyers = new Set(
  history.contractId === KOLA ? history.events.filter((e) => native(e.topic[0]) === "buyer_registered").map((e) => native(e.topic[1])) : [],
);
const contracts = new Set();
invoiceKeys.forEach(([key, entry], i) => {
  checks.push([`Invoice ${i + 1}`, key, null]);
  const inv = scValToNative(entry.val.contractData().val());
  for (const party of [inv.supplier, inv.buyer, inv.funder]) if (party?.startsWith("C")) contracts.add(party);
  buyers.add(inv.buyer);
  checks.push([`Document lock of invoice ${i + 1}`, data(KOLA, vec(sym("DocHash"), xdr.ScVal.scvBytes(inv.doc_hash))), null]);
});
for (const b of buyers) {
  checks.push([`Buyer record ${b.slice(0, 6)}…`, data(KOLA, vec(sym("Buyer"), new Address(b).toScVal())), null]);
  checks.push([`Buyer profile ${b.slice(0, 6)}…`, data(KOLA, vec(sym("BuyerProfile"), new Address(b).toScVal())), null]);
}
for (const c of contracts) {
  checks.push([`Passkey account ${c.slice(0, 6)}…`, instance(c), `--id ${c}`]);
  const key = balance(c);
  checks.push([`KUSD balance of ${c.slice(0, 6)}…`, key, `--id ${KUSD} --key-xdr ${vec(sym("Balance"), new Address(c).toScVal()).toXDR("base64")}`]);
}

// 3. Report.
const latest = (await server.getLatestLedger()).sequence;
const found = await fetchAll(checks.map(([, key]) => key));
const days = (ledger) => ((ledger - latest) * SECONDS_PER_LEDGER) / 86400;
const fixes = [];
for (const [name, key, extendArgs] of checks) {
  const entry = found.get(key.toXDR("base64"));
  // No balance entry means the account never held KUSD; no buyer record means
  // nothing has been counted for that buyer yet; a rejected or cancelled invoice
  // has no lock. Anything else missing matters.
  if (!entry) {
    if (!/^(KUSD balance|Buyer record|Document lock)/.test(name)) console.log(`missing  ${name}`);
    continue;
  }
  const left = days(entry.liveUntilLedgerSeq);
  if (left >= minDays) continue;
  console.log(`${left.toFixed(1).padStart(5)} d  ${name}`);
  fixes.push(extendArgs ?? `--id ${KOLA} --key-xdr ${key.contractData().key().toXDR("base64")}`);
}
const lowest = Math.min(...[...found.values()].map((e) => days(e.liveUntilLedgerSeq)));
console.log(
  `${found.size} entries checked, ${invoiceKeys.length} invoices. Shortest time left: ${lowest.toFixed(1)} days. ` +
    (fixes.length ? `${fixes.length} under ${minDays} days; to extend them:` : `None under ${minDays} days.`),
);
for (const args of fixes) {
  console.log(`  stellar contract extend --network testnet --source "$SOURCE" ${args} --ledgers-to-extend 2000000 --durability persistent`);
}
const short = fixes.length;
process.exit(short ? 1 : 0);
