import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Page } from "../Shell";
import { useConfig } from "../../data/queries";
import { useVerifiedBuyers } from "../../data/buyers";
import { useSession } from "../../wallet/session";
import { useTx } from "../../ui/tx";
import { kola, findInvoiceForDocument } from "../../contract/kola";
import { DocumentDrop, type HashedFile } from "../../ui/DocumentDrop";
import { Amount, RecordBars, recordSummary } from "../../ui/bits";
import { parseAmount, bpsToPercent } from "../../lib/money";
import { quote, annualCost } from "../../lib/quote";
import { date, DAY, nowSeconds } from "../../lib/time";
import { invoiceRef } from "../../lib/refs";

const TERMS = [
  { label: "Net 30", days: 30 },
  { label: "Net 60", days: 60 },
  { label: "Net 90", days: 90 },
];

export function NewInvoice() {
  const { actor } = useSession();
  const tx = useTx();
  const navigate = useNavigate();
  const { data: cfg } = useConfig();
  const { data: buyers, isLoading: loadingBuyers } = useVerifiedBuyers();

  const [picked, setBuyer] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [askBps, setAskBps] = useState(9700);
  const [days, setDays] = useState(60);
  const [doc, setDoc] = useState<HashedFile | null>(null);
  const [busy, setBusy] = useState(false);

  const others = (buyers ?? []).filter((b) => b.address !== actor?.address);
  const buyer = picked ?? others[0]?.address ?? null;
  // Is this document already backing a live invoice? Checked before signing.
  const { data: docTaken = null } = useQuery({
    queryKey: ["doc", doc?.hex],
    queryFn: () => findInvoiceForDocument(doc!.hash),
    enabled: !!doc,
  });

  const face = parseAmount(amountText);
  const dueDate = nowSeconds() + days * DAY;
  const feeBps = cfg?.feeBps ?? 50;
  const q = useMemo(() => (face ? quote(face, askBps, feeBps) : null), [face, askBps, feeBps]);
  const cost = annualCost(askBps, feeBps, days * DAY);
  const chosen = others.find((b) => b.address === buyer);

  const problems = [
    !buyer && "Choose a buyer.",
    amountText && !face && "Enter an amount like 10,000.00.",
    face !== null && face <= 0n && "Amount must be above zero.",
    face && !q && "The advance leaves nothing after the fee.",
    docTaken !== null && `This document already backs ${invoiceRef(docTaken)}.`,
  ].filter(Boolean) as string[];
  const ready = !!actor && !!buyer && !!q && !!doc && docTaken === null && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || !actor || !buyer || !face || !doc) return;
    setBusy(true);
    const receipt = await tx.run(`Issue invoice for ${amountText} KUSD`, actor, (s) =>
      kola.createInvoice(s, { buyer, faceValue: face, askBps, dueDate, docHash: doc.hash }),
    );
    setBusy(false);
    if (receipt) navigate(`/invoice/${Number(receipt.value)}`);
  }

  return (
    <Page crumbs={<><a href="/supplier" onClick={(e) => { e.preventDefault(); navigate("/supplier"); }}>Receivables</a> / <b>New invoice</b></>}>
      <div className="head-row">
        <div>
          <h1>New invoice</h1>
          <p className="sub">Register a receivable on Kola. The buyer is asked to confirm it; once they do, any funder can pay you.</p>
        </div>
      </div>
      <div className="compose">
        <form onSubmit={submit}>
          <div className="group">
            <div className="field">
              <span className="label">Bill to</span>
              <span className="hint">Only buyers verified on Kola can be invoiced. That stops anyone inventing a buyer to confirm their own paper.</span>
              <div>
                {loadingBuyers && <div className="buyer-opt"><span /><span className="skel" style={{ width: "60%" }} /><span /></div>}
                {others.map((b) => (
                  <label key={b.address} className={`buyer-opt ${buyer === b.address ? "on" : ""}`}>
                    <input type="radio" name="buyer" checked={buyer === b.address} onChange={() => setBuyer(b.address)} />
                    <span>
                      {b.profile.name}
                      <div className="cell-2">
                        {b.profile.registrationId} · {b.profile.country}
                      </div>
                    </span>
                    <span className="cell-2 nowrap">
                      <RecordBars record={b.record} max={8} />
                      {recordSummary(b.record)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="group">
            <div className="field">
              <label htmlFor="amt">Amount owed by the buyer</label>
              <div className="input-affix">
                <input id="amt" className="input num" inputMode="decimal" placeholder="10,000.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} autoComplete="off" />
                <span>KUSD</span>
              </div>
            </div>
            <div className="field">
              <span className="label">Payment terms</span>
              <div className="seg" role="group">
                {TERMS.map((t) => (
                  <button type="button" key={t.days} aria-pressed={days === t.days} onClick={() => setDays(t.days)}>
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="hint">Due {date(dueDate)}</span>
            </div>
          </div>

          <div className="group">
            <div className="field">
              <label htmlFor="ask" style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Advance you'll accept</span>
                <span className="num">{bpsToPercent(askBps, 1)} of face</span>
              </label>
              <input id="ask" className="slider" type="range" min={9000} max={9950} step={25} value={askBps} onChange={(e) => setAskBps(Number(e.target.value))} />
              <span className="hint">
                A funder pays this share now; the buyer later pays the funder in full. Lower asks get funded faster.
              </span>
            </div>
          </div>

          <div className="group">
            <div className="field">
              <span className="label">Invoice document</span>
              <DocumentDrop value={doc} onChange={setDoc} />
              <span className="hint">The hash is locked on-chain so the same invoice can't be financed twice, here or by anyone else using Kola.</span>
            </div>
          </div>

          {problems.length > 0 && (
            <div className="field">
              {problems.map((p) => (
                <span key={p} className="err">{p}</span>
              ))}
            </div>
          )}
          <div className="group" style={{ display: "flex", gap: 8 }}>
            <button className="btn ink" type="submit" disabled={!ready}>
              {busy ? "Issuing…" : "Issue invoice"}
            </button>
            <button className="btn ghost" type="button" onClick={() => navigate("/supplier")}>
              Cancel
            </button>
          </div>
        </form>

        <aside className="sticky">
          <div className="panel">
            <div className="panel-h">
              <h3>If a funder takes it</h3>
              <span className="eyebrow">preview</span>
            </div>
            <div className="panel-b">
              <div className="quote-row">
                <span>Buyer owes</span>
                <span className="num">{q ? <Amount value={q.faceValue} /> : "—"}</span>
              </div>
              <div className="quote-row">
                <span>Funder pays now</span>
                <span className="num">{q ? <Amount value={q.price} /> : "—"}</span>
              </div>
              <div className="quote-row sub-row">
                <span>Kola fee, {bpsToPercent(feeBps)} of face</span>
                <span className="num">{q ? <Amount value={q.fee} /> : "—"}</span>
              </div>
              <div className="quote-row total">
                <span>You receive today</span>
                <span className="num">{q ? <Amount value={q.supplierReceives} /> : "—"}</span>
              </div>
              <p className="note" style={{ marginTop: 10 }}>
                Instead of waiting {days} days. Cost of getting paid early: {cost !== null ? `${(cost * 100).toFixed(1)}% a year` : "—"}
                {chosen ? `, backed by ${chosen.profile.name}'s promise to pay.` : "."}
              </p>
            </div>
          </div>
          <p className="note" style={{ marginTop: 12 }}>
            Issuing is one signature. You can withdraw the invoice any time before it's funded.
          </p>
        </aside>
      </div>
    </Page>
  );
}
