import { clock, shortDate } from "../lib/time";

/**
 * The buyer's confirmation, drawn as a rubber stamp. It only renders once
 * the contract records `confirmed_at`, so it is never decoration.
 */
export function Seal({ buyer, at, ledger, animate }: { buyer: string; at: number; ledger?: number; animate?: boolean }) {
  const ring = `CONFIRMED BY BUYER · ${buyer.toUpperCase().slice(0, 30)} · `;
  const year = new Date(at * 1000).getUTCFullYear();
  return (
    <svg
      className={`seal ${animate ? "stamped" : ""}`}
      style={animate ? undefined : { transform: "rotate(-9deg)", opacity: 0.9 }}
      viewBox="0 0 200 200"
      role="img"
      aria-label={`Confirmed by ${buyer} on ${shortDate(at)} ${year}`}
    >
      <defs>
        <path id="seal-ring" d="M100,100 m-74,0 a74,74 0 1,1 148,0 a74,74 0 1,1 -148,0" />
      </defs>
      <circle cx="100" cy="100" r="94" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx="100" cy="100" r="58" fill="none" stroke="currentColor" strokeWidth="1" />
      <text fontFamily="IBM Plex Mono" fontSize={ring.length > 44 ? 10.5 : 12.5} fontWeight={500} letterSpacing={ring.length > 44 ? 1.4 : 2.6} fill="currentColor">
        <textPath href="#seal-ring" textLength={462} lengthAdjust="spacing">
          {ring}
        </textPath>
      </text>
      <text x="100" y="94" textAnchor="middle" fontFamily="IBM Plex Serif" fontSize="22" fontWeight={600} fill="currentColor">
        {shortDate(at).toUpperCase()}
      </text>
      <text x="100" y="113" textAnchor="middle" fontFamily="IBM Plex Mono" fontSize="11" fill="currentColor">
        {year} · {clock(at)}
      </text>
      {ledger && (
        <text x="100" y="131" textAnchor="middle" fontFamily="IBM Plex Mono" fontSize="9.5" fill="currentColor">
          L {ledger.toLocaleString("en-US")}
        </text>
      )}
    </svg>
  );
}
