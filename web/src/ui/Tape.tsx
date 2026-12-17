import { Link } from "react-router";
import { useEvents, useLedger } from "../data/queries";
import { describeEvent } from "../screens/activityText";
import type { KolaEvent } from "../contract/events";
import { formatAmount } from "../lib/money";
import { invoiceRef } from "../lib/refs";
import { dateTime } from "../lib/time";
import { useNow } from "../lib/useNow";
import { TxLink } from "./bits";

/** "now", "4m ago", "20h ago", "3d ago": tape-width relative time. */
function ago(at: number, now: number): string {
  const d = Math.max(0, now - at);
  if (d < 60) return "now";
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86_400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86_400)}d ago`;
}

/** The amount an event moved, if it moved one. */
function amountOf(e: KolaEvent): bigint | null {
  for (const k of ["amount", "supplier_receives", "face_value"]) {
    const v = e.data[k];
    if (typeof v === "bigint") return v;
  }
  return null;
}

/**
 * The newest contract events, straight from Stellar RPC, newest on top. New
 * rows slide in as ledgers close; nothing here comes from a Kola server.
 */
export function Tape({ rows = 6 }: { rows?: number }) {
  const { data: events, isError } = useEvents();
  const { data: ledger } = useLedger();
  const now = useNow();
  const list = [...(events ?? [])].reverse().slice(0, rows);

  return (
    <div className="tape">
      <div className="tape-h">
        <span className="tape-live">
          <i className={isError ? "stale" : ""} />
          {isError ? "RPC unreachable" : "Live from the contract"}
        </span>
        <span className="mono muted">{ledger ? `ledger ${ledger.sequence.toLocaleString("en-US")}` : "…"}</span>
      </div>
      <ol>
        {!events &&
          Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="tape-skel">
              <span className="skel" style={{ width: `${70 - i * 12}%` }} />
            </li>
          ))}
        {events && list.length === 0 && <li className="tape-empty">No events in the last week of ledgers the RPC keeps.</li>}
        {list.map((e) => {
          const amount = amountOf(e);
          return (
            <li key={e.key}>
              <span className="tape-when" title={`${dateTime(e.at)} · ledger ${e.ledger}`}>{ago(e.at, now)}</span>
              <span className="tape-ref">
                {e.invoiceId ? <Link to={`/invoice/${e.invoiceId}`}>{invoiceRef(e.invoiceId)}</Link> : <span className="muted">registry</span>}
              </span>
              <span className={`tape-what k-${e.kind}`}>{describeEvent(e).short}</span>
              <span className="tape-amt">{amount != null ? formatAmount(amount, { decimals: 0 }) : ""}</span>
              <TxLink hash={e.txHash} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
