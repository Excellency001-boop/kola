/**
 * Kola's activity feed, read from contract events.
 * RPC keeps only about seven days of them, so older events come from
 * history.json, an archive built from the chain by scripts/history.mjs.
 * Both sources hold the same XDR and go through the same decoder.
 */
import { scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { config } from "../config";
import { server } from "./kola";

export type EventKind =
  | "invoice_created"
  | "invoice_confirmed"
  | "invoice_rejected"
  | "invoice_cancelled"
  | "invoice_funded"
  | "invoice_repaid"
  | "invoice_defaulted"
  | "buyer_registered"
  | "buyer_verified"
  | "buyer_suspended"
  | "config_updated"
  | "pause_changed";

export interface KolaEvent {
  key: string;
  kind: EventKind;
  /** Invoice id for invoice events. */
  invoiceId: number | null;
  /** The address in the event's topics (supplier, buyer, funder or payer). */
  party: string | null;
  ledger: number;
  at: number;
  txHash: string;
  data: Record<string, unknown>;
}

/** What the feed needs from an event, whichever source it came from. */
export interface RawEvent {
  ledger: number;
  /** Ledger close time, in unix seconds. */
  at: number;
  txHash: string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
}

export function decode(e: RawEvent): KolaEvent | null {
  const [name, first, second] = e.topic.map((t) => scValToNative(t) as unknown);
  if (typeof name !== "string") return null;
  const isInvoice = name.startsWith("invoice_");
  const raw = scValToNative(e.value) as unknown;
  return {
    // Each Kola call emits one event per name, so this identifies an event
    // the same way in the archive and on the RPC.
    key: `${e.txHash}:${name}`,
    kind: name as EventKind,
    invoiceId: isInvoice && first != null ? Number(first) : null,
    party: (isInvoice ? second : first) != null ? String(isInvoice ? second : first) : null,
    ledger: e.ledger,
    at: e.at,
    txHash: e.txHash,
    data: raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {},
  };
}

/** Ledger sequence encoded in an RPC paging cursor ("<toid>-<index>"). */
function cursorLedger(cursor: string): number {
  const toid = cursor.split("-")[0] ?? "0";
  return Number(BigInt(toid) >> 32n);
}

/**
 * RPC scans a bounded ledger range per request, so a page with no events
 * doesn't mean the end: keep following the cursor to the latest ledger.
 * After the first full scan only new ledgers are read.
 */
const cache: { events: KolaEvent[]; cursor?: string; seen: Set<string> } = { events: [], seen: new Set() };

interface Archive {
  contractId: string;
  events: { ledger: number; at: number; tx: string; topic: string[]; value: string }[];
}

/** Decodes the archive, or returns nothing if it belongs to another deployment. */
export function fromArchive(archive: Archive, contractId: string): RawEvent[] {
  if (archive.contractId !== contractId) return [];
  return archive.events.map((e) => ({
    ledger: e.ledger,
    at: e.at,
    txHash: e.tx,
    topic: e.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")),
    value: xdr.ScVal.fromXDR(e.value, "base64"),
  }));
}

/** The archived events alone: no network beyond the file, so the feed can show them at once. */
export async function getArchivedEvents(): Promise<KolaEvent[]> {
  const { default: archive } = await import("./history.json");
  add(fromArchive(archive, config.kolaId));
  return [...cache.events];
}

/** Every Kola event in the archive or still on the RPC, oldest first. */
export async function getEvents(maxPages = 40): Promise<KolaEvent[]> {
  const filters = [{ type: "contract" as const, contractIds: [config.kolaId] }];
  let cursor = cache.cursor;
  if (!cursor) {
    // The archive is complete up to its last event, so scan only from there.
    const archivedTo = (await getArchivedEvents()).at(-1)?.ledger ?? 0;
    const { oldestLedger } = await server.getHealth();
    // A margin, because the oldest ledger moves while we ask.
    const first = await server.getEvents({ filters, startLedger: Math.max(oldestLedger + 50, archivedTo), limit: 200 });
    add(first.events.map(fromRpc));
    cursor = first.cursor;
    if (cursorLedger(cursor) >= first.latestLedger) return done(cursor);
  }
  for (let page = 0; page < maxPages; page++) {
    const res = await server.getEvents({ filters, cursor, limit: 200 });
    add(res.events.map(fromRpc));
    cursor = res.cursor;
    if (res.events.length < 200 && cursorLedger(cursor) >= res.latestLedger) break;
  }
  return done(cursor);
}

function fromRpc(e: rpc.Api.EventResponse): RawEvent {
  return { ledger: e.ledger, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000), txHash: e.txHash, topic: e.topic, value: e.value };
}

function add(events: RawEvent[]) {
  for (const e of events) {
    const decoded = decode(e);
    if (!decoded || cache.seen.has(decoded.key)) continue;
    cache.seen.add(decoded.key);
    cache.events.push(decoded);
  }
}

function done(cursor: string): KolaEvent[] {
  cache.cursor = cursor;
  return [...cache.events];
}
