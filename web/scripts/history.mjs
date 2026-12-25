// Archives the Kola contract's events to src/contract/history.json.
//
// Stellar RPC keeps events for about seven days, so without this the app's
// history would empty out a week after the last transaction. Events come from
// stellar.expert's index; each one is then looked up on Horizon, which must
// return a successful transaction that called this contract. Events the RPC
// still holds must match it byte for byte, or the script stops.
//
//   cd web && node scripts/history.mjs

import fs from "node:fs";
import { Address, xdr } from "@stellar/stellar-sdk";

const KOLA = "CDC3372SOEBIGCDTQVZIW3LYAA4UV4GZVH3UWOZGWV5P4TW5LWP7XYS7";
const EXPERT = "https://api.stellar.expert";
const HORIZON = "https://horizon-testnet.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";
const OUT = new URL("../src/contract/history.json", import.meta.url);

async function json(url, init) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) return res.json();
    if (attempt === 4) throw new Error(`${res.status} from ${url}`);
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
}

async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params && { params }) });
  const { result, error } = await json(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
}

const kolaArg = new Address(KOLA).toScVal().toXDR("base64");

/** Finds the event's transaction on Horizon and checks that it called Kola. */
async function toRow(e) {
  const operationId = BigInt(e.id.split("-")[0]);
  const op = await json(`${HORIZON}/operations/${operationId}`);
  if (!op.transaction_successful || op.parameters?.[0]?.value !== kolaArg) {
    throw new Error(`Event ${e.id}: operation ${operationId} is not a successful call to Kola`);
  }
  return { ledger: Number(operationId >> 32n), at: e.ts, tx: op.transaction_hash, topic: e.topicsXdr, value: e.bodyXdr };
}

// 1. The full index, oldest first.
const indexed = [];
for (let path = `/explorer/testnet/contract/${KOLA}/events?order=asc&limit=200`; ; ) {
  const page = await json(EXPERT + path);
  const records = page._embedded.records;
  indexed.push(...records);
  if (records.length < 200) break;
  path = page._links.next.href;
}

// 2. Each event's transaction, a few at a time to stay under rate limits.
const events = [];
for (let i = 0; i < indexed.length; i += 8) events.push(...(await Promise.all(indexed.slice(i, i + 8).map(toRow))));

// 3. Compare with the events the RPC still holds.
const id = (tx, topic) => `${tx}:${topic[0]}`;
const byId = new Map(events.map((e) => [id(e.tx, e.topic), e]));
if (byId.size !== events.length) throw new Error("Two events share a transaction and a name");
const canonical = (v) => xdr.ScVal.fromXDR(v, "base64").toXDR("base64");
const same = (a, b) => [...a.topic, a.value].map(canonical).join() === [...b.topic, b.value].map(canonical).join();
const filters = [{ type: "contract", contractIds: [KOLA] }];
const { oldestLedger } = await rpc("getHealth");
let page = await rpc("getEvents", { startLedger: oldestLedger + 50, filters, pagination: { limit: 200 } });
let compared = 0;
for (;;) {
  for (const live of page.events) {
    const row = byId.get(id(live.txHash, live.topic));
    if (!row || row.ledger !== live.ledger || !same(row, live)) throw new Error(`Archive and RPC disagree on ${live.txHash}`);
    compared++;
  }
  if (Number(BigInt(page.cursor.split("-")[0]) >> 32n) >= page.latestLedger - 1) break;
  page = await rpc("getEvents", { filters, pagination: { limit: 200, cursor: page.cursor } });
}

const rows = events.map((e) => "    " + JSON.stringify(e)).join(",\n");
fs.writeFileSync(OUT, `{\n  "contractId": "${KOLA}",\n  "events": [\n${rows}\n  ]\n}\n`);
const day = (e) => new Date(e.at * 1000).toISOString().slice(0, 10);
console.log(`${events.length} events archived, ${day(events[0])} to ${day(events.at(-1))}. ${compared} still on the RPC, all identical.`);
