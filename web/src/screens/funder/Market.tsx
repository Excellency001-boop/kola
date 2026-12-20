import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Page } from "../Shell";
import { useAccount, useBuyers, useConfig, useInvoices } from "../../data/queries";
import { useSession } from "../../wallet/session";
import { useTx } from "../../ui/tx";
import { kola, type Invoice } from "../../contract/kola";
import { Amount, Empty, ListState, unreachable, Party, RecordBars, RecordGrid, SkeletonRows, StatusLabel, recordSummary } from "../../ui/bits";
import { quote, annualYield } from "../../lib/quote";
import { formatAmount, bpsToPercent } from "../../lib/money";
import { date, DAY } from "../../lib/time";
import { useNow } from "../../lib/useNow";
import { invoiceRef } from "../../lib/refs";
import { creditSummary, daysOverdue, type CreditSummary } from "../../lib/credit";

type Sort = "yield" | "due" | "size";

export function Market() {
  const { actor } = useSession();
  const { data: cfg } = useConfig();
  const invoicesQuery = useInvoices();
  const { data: invoices, isLoading } = invoicesQuery;
  const { data: buyers } = useBuyers(invoices);
  const [sort, setSort] = useState<Sort>("yield");
  const [selected, setSelected] = useState<number | null>(null);
  const now = useNow();
  const feeBps = cfg?.feeBps ?? 50;

  const rows = useMemo(() => {
    const open = (invoices ?? []).filter((i) => i.status === "Confirmed" && i.dueDate > now);
    return open
      .map((inv) => {
        const q = quote(inv.faceValue, inv.askBps, feeBps)!;
        return { inv, q, y: annualYield(q.price, inv.faceValue, inv.dueDate - now) ?? 0 };
      })
      .sort((a, b) =>
        sort === "yield" ? b.y - a.y : sort === "due" ? a.inv.dueDate - b.inv.dueDate : Number(b.inv.faceValue - a.inv.faceValue),
      );
  }, [invoices, feeBps, sort, now]);

  // Each buyer's payment behaviour, from the same invoices: on-time share and anything past due now.
  const credit = useMemo(() => {
    const map = new Map<string, CreditSummary>();
    for (const { inv } of rows) if (!map.has(inv.buyer)) map.set(inv.buyer, creditSummary(invoices ?? [], inv.buyer, now));
    return map;
  }, [rows, invoices, now]);

  // Keep the selection while it is still listed; otherwise show the top row.
  const current = rows.find((r) => r.inv.id === selected) ?? rows[0];

  return (
    <Page crumbs={<b>Confirmed invoices</b>}>
      <div className="split">
        <div>
          <div className="head-row" style={{ marginBottom: 16 }}>
            <div>
              <h1>Confirmed invoices</h1>
              <p className="sub">
                Each one was confirmed on-chain by a verified buyer. You pay the price now and the buyer pays you the face value on the due date.
              </p>
            </div>
          </div>
          <div className="filters">
            <span className="eyebrow" style={{ marginRight: 4 }}>Sort</span>
            <div className="seg" role="group">
              {(["yield", "due", "size"] as Sort[]).map((s) => (
                <button key={s} aria-pressed={sort === s} onClick={() => setSort(s)}>
                  {s === "yield" ? "Yield" : s === "due" ? "Due soonest" : "Size"}
                </button>
              ))}
            </div>
          </div>
          <table className="market">
            <thead>
              <tr>
                <th>Buyer · record</th>
                <th>Supplier</th>
                <th className="r">Face</th>
                <th className="r">You pay</th>
                <th className="r">Tenor</th>
                <th className="r">Yield p.a.</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && !unreachable(invoicesQuery) && <SkeletonRows cols={6} />}
              {rows.map(({ inv, q, y }) => {
                const b = buyers?.get(inv.buyer);
                return (
                  <tr key={inv.id} className={`row ${current?.inv.id === inv.id ? "sel" : ""}`} onClick={() => setSelected(inv.id)}>
                    <td>
                      {b?.profile?.name ?? <Party address={inv.buyer} />}
                      <div className="cell-2 nowrap">
                        {b?.record && <RecordBars record={b.record} />}
                        {b?.record ? recordSummary(b.record) : "…"}
                        {(credit.get(inv.buyer)?.overdue.length ?? 0) > 0 && (
                          <span className="overdue-flag"> · {credit.get(inv.buyer)!.overdue.length} overdue</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Party address={inv.supplier} sub={invoiceRef(inv.id)} />
                    </td>
                    <td className="r"><Amount value={inv.faceValue} /></td>
                    <td className="r"><Amount value={q.price} /></td>
                    <td className="r num">{Math.max(1, Math.round((inv.dueDate - now) / DAY))} d</td>
                    <td className="r num" style={{ fontWeight: 500 }}>{(y * 100).toFixed(1)}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && (
            <ListState
              query={invoicesQuery}
              loading={null}
              empty={<Empty title="Nothing to fund right now">Invoices appear here the moment a buyer confirms them.</Empty>}
            />
          )}
          <p className="note" style={{ marginTop: 14 }}>
            Yield is the discount annualised on the price you pay, assuming repayment on the due date. Late payments still reach you; defaults are recorded against the buyer permanently.
          </p>
        </div>

        <div className="sticky">{current && <FundPanel key={current.inv.id} inv={current.inv} buyer={buyers?.get(current.inv.buyer)} credit={credit.get(current.inv.buyer)} now={now} meIsSupplier={current.inv.supplier === actor?.address} />}</div>
      </div>
    </Page>
  );
}

function FundPanel({
  inv,
  buyer,
  credit,
  now,
  meIsSupplier,
}: {
  inv: Invoice;
  buyer?: { profile: import("../../contract/kola").BuyerProfile | null; record: import("../../contract/kola").BuyerRecord };
  credit?: CreditSummary;
  now: number;
  meIsSupplier: boolean;
}) {
  const { actor } = useSession();
  const tx = useTx();
  const { data: cfg } = useConfig();
  const { data: account } = useAccount(actor?.address);
  const [busy, setBusy] = useState(false);
  const feeBps = cfg?.feeBps ?? 50;
  const q = quote(inv.faceValue, inv.askBps, feeBps)!;
  const balance = account?.kusd ?? null;
  const short = balance !== null && balance < q.price;
  const gain = inv.faceValue - q.price;

  return (
    <>
      <div className="panel">
        <div className="panel-h">
          <h3>Fund {invoiceRef(inv.id)}</h3>
          <StatusLabel status={inv.status} />
        </div>
        <div className="panel-b">
          <div className="quote-row"><span>You pay now</span><span className="num">{formatAmount(q.price)}</span></div>
          <div className="quote-row sub-row"><span>to the supplier</span><span className="num">{formatAmount(q.supplierReceives)}</span></div>
          <div className="quote-row sub-row"><span>Kola fee, {bpsToPercent(feeBps)} of face</span><span className="num">{formatAmount(q.fee)}</span></div>
          <div className="quote-row"><span>Buyer pays you, {date(inv.dueDate)}</span><span className="num">{formatAmount(inv.faceValue)}</span></div>
          <div className="quote-row total">
            <span>Your return</span>
            <span className="num">+{formatAmount(gain)} · {((Number(gain) / Number(q.price)) * 100).toFixed(2)}%</span>
          </div>
        </div>
      </div>
      {buyer?.profile && (
        <div className="panel">
          <div className="panel-h">
            <h3><Link className="link" to={`/buyers/${inv.buyer}`}>{buyer.profile.name}</Link></h3>
            <span className="eyebrow ok">{buyer.profile.status}</span>
          </div>
          <div className="panel-b">
            <div className="note">
              {buyer.profile.registrationId} · {buyer.profile.country}
              {buyer.profile.verifiedAt ? ` · accepted ${date(buyer.profile.verifiedAt)} from its own wallet` : ""}
            </div>
            <RecordGrid record={buyer.record} />
            {credit && <CreditSignal credit={credit} now={now} />}
            <div className="note">{formatAmount(buyer.record.volumeRepaid, { decimals: 0 })} KUSD repaid through Kola. Written by the contract, not by Kola staff.</div>
          </div>
        </div>
      )}
      <div style={{ marginTop: 14 }}>
        <button
          className="btn kola wide"
          disabled={busy || !actor || short || meIsSupplier}
          onClick={async () => {
            setBusy(true);
            const ok = await tx.run(`Fund ${invoiceRef(inv.id)}`, actor!, (s) => kola.fund(s, inv.id));
            if (!ok) setBusy(false);
          }}
        >
          {meIsSupplier ? "You issued this invoice" : short ? `Needs ${formatAmount(q.price)} KUSD` : busy ? "Funding…" : `Fund for ${formatAmount(q.price)} KUSD`}
        </button>
        {!actor && (
          <p className="note" style={{ textAlign: "center" }}>
            <Link className="link" to="/">Open an account</Link> to fund. A passkey takes a minute and needs no wallet.
          </p>
        )}
        <p className="note" style={{ marginTop: 8, textAlign: "center" }}>
          One signature. Funds go straight to the supplier. <Link className="link" to={`/invoice/${inv.id}`}>Open the note</Link>
        </p>
      </div>
    </>
  );
}

/** What a funder should know before pricing this buyer, in plain words, from its invoices on the contract. */
function CreditSignal({ credit, now }: { credit: CreditSummary; now: number }) {
  const paid = credit.payments.length;
  const onTime = credit.payments.filter((p) => p.state === "early" || p.state === "on-due").length;
  const oldest = credit.overdue[0];
  return (
    <ul className="signal">
      <li>
        {paid
          ? `${onTime} of ${paid} repayments on time${credit.medianDays && credit.medianDays > 0 ? `; typically ${days(credit.medianDays)} late` : ""}.`
          : "No repayments yet, so there is nothing on record to price from."}
      </li>
      {oldest && (
        <li className="bad">
          {credit.overdue.length === 1 ? "1 funded invoice is" : `${credit.overdue.length} funded invoices are`} past due and unpaid now (
          {formatAmount(credit.overdue.reduce((s, i) => s + i.faceValue, 0n), { decimals: 0 })} KUSD, oldest {days(daysOverdue(oldest.dueDate, now))}). It becomes a default on the record if still unpaid after the grace period.
        </li>
      )}
    </ul>
  );
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
