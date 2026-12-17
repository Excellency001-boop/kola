import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Payment } from "../lib/credit";
import { formatAmount } from "../lib/money";
import { invoiceRef } from "../lib/refs";
import { date, shortDate } from "../lib/time";

/**
 * Chart colours, checked with the dataviz palette validator against the sheet
 * colour: lightness, chroma, normal-vision and colour-blind separation all
 * pass. Late and on-time sit only 7.9 apart for protan vision, so state is
 * never colour alone: position (above or below the due-date line), a hatch
 * for defaults, the legend, the tooltip and the table all carry it too.
 */
const COLOR = { ok: "#2E8B57", late: "#C28A22", defaulted: "#A33224" } as const;

const H = 196;
const PAD = { top: 12, right: 12, bottom: 26, left: 72 };

function describe(p: Payment): string {
  const d = Math.abs(p.days);
  const unit = d === 1 ? "day" : "days";
  if (p.state === "defaulted") return `unpaid, ${d} ${unit} past due`;
  if (p.state === "on-due") return "paid on the due date";
  return p.state === "early" ? `paid ${d} ${unit} early` : `paid ${d} ${unit} late`;
}

/** A round step for the day axis: 1, 2, 5, 10, 15, 30… */
function step(max: number): number {
  for (const s of [1, 2, 5, 10, 15, 30, 60, 90, 180]) if (max / s <= 3) return s;
  return 365;
}

export function PaymentChart({ payments }: { payments: Payment[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const late = Math.max(0, ...payments.map((p) => p.days));
  const early = Math.max(0, ...payments.map((p) => -p.days));
  const s = step(Math.max(late, early, 3));
  const top = Math.max(s, Math.ceil(late / s) * s);
  const bottom = Math.max(s, Math.ceil(early / s) * s);
  const plotH = H - PAD.top - PAD.bottom;
  const zero = PAD.top + (plotH * top) / (top + bottom);
  const y = (days: number) => zero - (days / (top + bottom)) * plotH;

  const plotW = width - PAD.left - PAD.right;
  const band = plotW / Math.max(payments.length, 1);
  const barW = Math.max(4, Math.min(18, band * 0.56));
  const ticks: number[] = [];
  for (let t = -bottom; t <= top; t += s) ticks.push(t);

  const active = hover != null ? payments[hover] : undefined;
  const activeX = hover != null ? PAD.left + band * hover + band / 2 : 0;

  return (
    <div className="pchart" ref={box}>
      <div className="pchart-legend" aria-hidden>
        <span><i style={{ background: COLOR.ok }} />On or before the due date</span>
        <span><i style={{ background: COLOR.late }} />Late</span>
        <span><i className="hatch" style={{ color: COLOR.defaulted }} />Defaulted, unpaid</span>
      </div>
      <div className="pchart-plot">
      <svg width={width} height={H} role="img" aria-label={`Payment timing for ${payments.length} invoices; details in the table below`}>
        <defs>
          <pattern id="pc-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill={COLOR.defaulted} fillOpacity=".18" />
            <line x1="0" y1="0" x2="0" y2="5" stroke={COLOR.defaulted} strokeWidth="2" />
          </pattern>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "pc-zero" : "pc-grid"} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="pc-tick">
              {t === 0 ? "due date" : t > 0 ? `${t}d late` : `${-t}d early`}
            </text>
          </g>
        ))}

        {payments.map((p, i) => {
          const cx = PAD.left + band * i + band / 2;
          const x = cx - barW / 2;
          const fill = p.state === "defaulted" ? "url(#pc-hatch)" : p.state === "late" ? COLOR.late : COLOR.ok;
          const dim = hover != null && hover !== i;
          let bar;
          if (p.days === 0) {
            // Paid on the day: a stub on the line, so it still reads as a mark.
            bar = <rect x={x} y={zero - 2} width={barW} height={4} rx={2} fill={fill} />;
          } else {
            const up = p.days > 0;
            const h = Math.max(3, Math.abs(y(p.days) - zero));
            const r = Math.min(4, barW / 2, h);
            // Rounded at the data end only; square where it meets the due-date line.
            const d = up
              ? `M${x},${zero} V${zero - h + r} Q${x},${zero - h} ${x + r},${zero - h} H${x + barW - r} Q${x + barW},${zero - h} ${x + barW},${zero - h + r} V${zero} Z`
              : `M${x},${zero} V${zero + h - r} Q${x},${zero + h} ${x + r},${zero + h} H${x + barW - r} Q${x + barW},${zero + h} ${x + barW},${zero + h - r} V${zero} Z`;
            bar = <path d={d} fill={fill} stroke={p.state === "defaulted" ? COLOR.defaulted : "none"} strokeWidth={p.state === "defaulted" ? 1 : 0} />;
          }
          return (
            <g key={p.id} className={`pc-bar ${dim ? "dim" : ""}`}>
              {bar}
              {/* The hit target is the whole column, wider and taller than the bar. */}
              <rect
                x={PAD.left + band * i}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
        {/* Due dates under the bars: every bar when there's room, else first and last. */}
        {payments.map((p, i) =>
          band >= 52 || i === 0 || i === payments.length - 1 ? (
            <text key={p.id} x={PAD.left + band * i + band / 2} y={H - 6} textAnchor={band >= 52 ? "middle" : i === 0 ? "start" : "end"} className="pc-tick">
              {shortDate(p.dueDate)}
            </text>
          ) : null,
        )}
      </svg>
      {active && (
        <div
          className={`pchart-tip ${activeX > width - 230 ? "flip" : ""}`}
          // Beside the bar, at the due-date line: never over the legend or the bar itself.
          style={{ left: activeX > width - 230 ? activeX - barW / 2 - 10 : activeX + barW / 2 + 10, top: zero }}
        >
          <b className="num">{invoiceRef(active.id)}</b> · {formatAmount(active.faceValue)} KUSD
          <div>Due {date(active.dueDate)}{active.paidAt ? ` · paid ${date(active.paidAt)}` : ""}</div>
          <div className={`pchart-tip-s ${active.state}`}>{describe(active)}</div>
        </div>
      )}
      </div>
    </div>
  );
}

/** The same data as a table: the chart's accessible twin. */
export function PaymentTable({ payments }: { payments: Payment[] }) {
  return (
    <table className="ptable pay">
      <thead>
        <tr>
          <th>Invoice</th>
          <th className="r">Face value</th>
          <th>Due</th>
          <th>Paid</th>
          <th className="r">Timing</th>
        </tr>
      </thead>
      <tbody>
        {[...payments].reverse().map((p) => (
          <tr key={p.id}>
            <td className="num"><Link className="link" to={`/invoice/${p.id}`}>{invoiceRef(p.id)}</Link></td>
            <td className="r num">{formatAmount(p.faceValue)}</td>
            <td className="num">{date(p.dueDate)}</td>
            <td className="num">{p.paidAt ? date(p.paidAt) : <span className="bad">unpaid</span>}</td>
            <td className={`r timing ${p.state}`}>{describe(p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
