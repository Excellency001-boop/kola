import { useState, useSyncExternalStore, type ReactNode } from "react";
import { links } from "../config";
import type { Status, BuyerRecord } from "../contract/kola";
import { formatAmount } from "../lib/money";
import { shortAddress, shortHash } from "../lib/address";
import { directory } from "../wallet/directory";

export function Amount({ value, unit, split }: { value: bigint; unit?: boolean; split?: boolean }) {
  const text = formatAmount(value);
  if (split) {
    const [whole, cents] = text.split(".");
    return (
      <span className="num">
        {whole}
        <small>.{cents}</small>
      </span>
    );
  }
  return (
    <span className="num">
      {text}
      {unit && <span className="muted"> KUSD</span>}
    </span>
  );
}

export const statusLabel: Record<Status, string> = {
  Issued: "Issued",
  Confirmed: "Confirmed",
  Funded: "Funded",
  Repaid: "Repaid",
  Rejected: "Rejected",
  Cancelled: "Cancelled",
  Defaulted: "Defaulted",
};

export const StatusLabel = ({ status }: { status: Status }) => (
  <span className={`st ${status.toLowerCase()}`}>{statusLabel[status]}</span>
);

export function useName(address: string | null | undefined, verifiedName?: string | null): string | null {
  useSyncExternalStore(directory.subscribe, directory.snapshot);
  if (!address) return null;
  return verifiedName ?? directory.name(address);
}

/** An address as a person reads it: a name when known, otherwise G…XXXX. */
export function Party({ address, name, sub }: { address: string; name?: string | null; sub?: ReactNode }) {
  const label = useName(address, name);
  return (
    <span className="addr" title={address}>
      {label ?? <span className="num">{shortAddress(address)}</span>}
      {sub === undefined ? label && <div className="cell-2 num">{shortAddress(address)}</div> : sub !== null && <div className="cell-2">{sub}</div>}
    </span>
  );
}

export function TxLink({ hash, children }: { hash: string; children?: ReactNode }) {
  return (
    <a className="tx" href={links.tx(hash)} target="_blank" rel="noreferrer" title={hash}>
      {children ?? shortHash(hash)}
    </a>
  );
}

export function AccountLink({ address }: { address: string }) {
  return (
    <a className="tx" href={links.account(address)} target="_blank" rel="noreferrer" title={address}>
      {shortAddress(address)}
    </a>
  );
}

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="addr-copy"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** One bar per settled invoice: green on time, amber late, red default. */
export function RecordBars({ record, max = 10 }: { record: BuyerRecord; max?: number }) {
  const bars = [
    ...Array<string>(record.repaidOnTime).fill(""),
    ...Array<string>(record.repaidLate).fill("l"),
    ...Array<string>(record.defaulted).fill("d"),
  ].slice(-max);
  if (bars.length === 0) return null;
  return (
    <span className="rec" aria-hidden>
      {bars.map((c, i) => (
        <i key={i} className={c} />
      ))}
    </span>
  );
}

export function recordSummary(r: BuyerRecord): string {
  const parts = [];
  if (r.repaidOnTime) parts.push(`${r.repaidOnTime} on time`);
  if (r.repaidLate) parts.push(`${r.repaidLate} late`);
  if (r.defaulted) parts.push(`${r.defaulted} defaulted`);
  return parts.length ? parts.join(" · ") : "No repayments yet";
}

export function RecordGrid({ record }: { record: BuyerRecord }) {
  return (
    <div className="grid-rec">
      <div>
        <span className="num">{record.repaidOnTime}</span>
        <span>on time</span>
      </div>
      <div>
        <span className="num">{record.repaidLate}</span>
        <span>late</span>
      </div>
      <div>
        <span className="num" style={record.defaulted ? { color: "var(--kola)" } : undefined}>
          {record.defaulted}
        </span>
        <span>defaulted</span>
      </div>
      <div>
        <span className="num">{record.rejected}</span>
        <span>rejected</span>
      </div>
    </div>
  );
}

export function Figure({ k, v, n }: { k: string; v: ReactNode; n?: ReactNode }) {
  return (
    <div className="fig">
      <div className="fig-k">{k}</div>
      <div className="fig-v">{v}</div>
      {n && <div className="fig-n">{n}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}

/** The parts of a react-query result that decide what an empty list means. */
type ListQuery = { data: unknown; errorUpdateCount: number; isFetching: boolean; refetch: () => unknown };

/**
 * True once a query has failed and has never loaded. Polling sends a query
 * with no data back to "pending" on every attempt, so `isError` alone flickers;
 * the error count does not reset.
 */
export const unreachable = (q: { data: unknown; errorUpdateCount: number }) => q.data === undefined && q.errorUpdateCount > 0;

/**
 * Shown where a list has no rows. An empty list is only "empty" once the
 * chain has answered: before that it is loading, and if the RPC failed it is
 * unknown, which must never read as "you have nothing".
 */
export function ListState({ query, empty, loading = <SkeletonBlock /> }: { query: ListQuery; empty: ReactNode; loading?: ReactNode }) {
  if (query.data !== undefined) return <>{empty}</>;
  if (unreachable(query)) return <Unavailable retrying={query.isFetching} onRetry={() => void query.refetch()} />;
  return <>{loading}</>;
}

export function Unavailable({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <div className="empty unavailable" role="alert">
      <h3>Can't reach Stellar testnet</h3>
      <div>The RPC didn't answer, so this can't be read from the contract right now. Nothing here is lost: it lives on-chain.</div>
      <button className="btn sm" disabled={retrying} onClick={onRetry}>
        {retrying ? "Trying…" : "Try again"}
      </button>
    </div>
  );
}

function SkeletonBlock() {
  return (
    <div className="skel-block" aria-busy="true" aria-label="Loading from the contract">
      <span className="skel" style={{ width: "62%" }} />
      <span className="skel" style={{ width: "44%" }} />
    </div>
  );
}

export function SkeletonRows({ rows = 4, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r}>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c}>
              <span className="skel" style={{ width: `${40 + ((r * 7 + c * 13) % 50)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
