/**
 * Kola's activity feed, read directly from contract events over RPC.
 * RPC keeps a rolling window of recent ledgers; older history still shows
 * through the timestamps stored on each invoice, just without tx links.
 */
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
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

function decode(e: rpc.Api.EventResponse): KolaEvent | null {
  const [name, first, second] = e.topic.map((t) => scValToNative(t) as unknown);
  if (typeof name !== "string") return null;
  const isInvoice = name.startsWith("invoice_");
  const raw = scValToNative(e.value) as unknown;
  return {
    key: e.id,
    kind: name as EventKind,
    invoiceId: isInvoice && first != null ? Number(first) : null,
    party: (isInvoice ? second : first) != null ? String(isInvoice ? second : first) : null,
    ledger: e.ledger,
    at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000),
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

/** All Kola events the RPC still retains, oldest first. */
export async function getEvents(maxPages = 40): Promise<KolaEvent[]> {
  const filters = [{ type: "contract" as const, contractIds: [config.kolaId] }];
  let cursor = cache.cursor;
  if (!cursor) {
    const { oldestLedger } = await server.getHealth();
    // A margin, because the oldest ledger moves while we ask.
    const first = await server.getEvents({ filters, startLedger: oldestLedger + 50, limit: 200 });
    add(first.events);
    cursor = first.cursor;
    if (cursorLedger(cursor) >= first.latestLedger) return done(cursor);
  }
  for (let page = 0; page < maxPages; page++) {
    const res = await server.getEvents({ filters, cursor, limit: 200 });
    add(res.events);
    cursor = res.cursor;
    if (res.events.length < 200 && cursorLedger(cursor) >= res.latestLedger) break;
  }
  return done(cursor);
}

function add(events: rpc.Api.EventResponse[]) {
  for (const e of events) {
    if (cache.seen.has(e.id)) continue;
    const decoded = decode(e);
    if (!decoded) continue;
    cache.seen.add(e.id);
    cache.events.push(decoded);
  }
}

function done(cursor: string): KolaEvent[] {
  cache.cursor = cursor;
  return [...cache.events];
}
