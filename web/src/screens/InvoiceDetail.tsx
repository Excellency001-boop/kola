import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { Page } from "./Shell";
import { eventsFor, useAccount, useBuyerProfile, useBuyerRecord, useConfig, useEvents, useInvoice } from "../data/queries";
import { useSession } from "../wallet/session";
import { useTx } from "../ui/tx";
import { kola, type Invoice } from "../contract/kola";
import type { KolaEvent, EventKind } from "../contract/events";
import { Copy, Empty, RecordGrid, StatusLabel, TxLink, AccountLink, Unavailable, useName } from "../ui/bits";
import { Seal } from "../ui/Seal";
import { DocumentDrop, type HashedFile } from "../ui/DocumentDrop";
import { quote, annualYield } from "../lib/quote";
import { bpsToPercent, formatAmount } from "../lib/money";
import { clock, date, dateTime, daysBetween, nowSeconds, relative } from "../lib/time";
import { invoiceRef } from "../lib/refs";
import { config, links } from "../config";
import { shortAddress } from "../lib/address";

export function InvoiceDetail() {
  const raw = useParams().id ?? "";
  const id = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  const { data: invoice, isLoading, isFetching, refetch, errorUpdateCount, dataUpdatedAt } = useInvoice(id);
  if (!(id >= 1))
    return (
      <Page crumbs={<b>Invoices</b>}>
        <Empty title="Not an invoice number">Kola invoice numbers are whole numbers, like 20 for KL-0020.</Empty>
      </Page>
    );
  if (dataUpdatedAt === 0 && errorUpdateCount > 0)
    return (
      <Page crumbs={<b>{invoiceRef(id)}</b>}>
        <Unavailable retrying={isFetching} onRetry={() => void refetch()} />
      </Page>
    );
  if (isLoading) return <Page crumbs={<b>{invoiceRef(id)}</b>}><span className="skel" style={{ width: 240 }} /></Page>;
  if (!invoice)
    return (
      <Page crumbs={<b>{invoiceRef(id)}</b>}>
        <Empty title={`No invoice ${invoiceRef(id)}`}>The contract has no invoice with that number.</Empty>
      </Page>
    );
  return <Detail invoice={invoice} />;
}

function Detail({ invoice: inv }: { invoice: Invoice }) {
  const { data: events } = useEvents();
  const { data: cfg } = useConfig();
  const { data: profile } = useBuyerProfile(inv.buyer);
  const { data: record } = useBuyerRecord(inv.buyer);
  const supplierName = useName(inv.supplier);
  const buyerName = profile?.name ?? shortAddress(inv.buyer);
  const mine = eventsFor(events, inv.id);
  const find = (k: EventKind) => mine.find((e) => e.kind === k);
  const q = quote(inv.faceValue, inv.askBps, cfg?.feeBps ?? 50);
  const funded = find("invoice_funded");

  // Stamp the seal with motion only when the confirmation lands while watching.
  const [firstStatus] = useState(inv.status);
  const animateSeal = firstStatus === "Issued" && inv.confirmedAt !== null;

  const stamp: Partial<Record<Invoice["status"], [string, string]>> = {
    Repaid: ["Paid", "ok"],
    Rejected: ["Rejected", "bad"],
    Defaulted: ["Overdue", "bad"],
    Cancelled: ["Withdrawn", "muted"],
  };
  const term = daysBetween(inv.createdAt, inv.dueDate);

  return (
    <Page
      crumbs={<><Link to="/activity">Invoices</Link> / <b>{invoiceRef(inv.id)}</b></>}
      actions={
        <>
          <Copy text={window.location.href} label="Copy link" />
          <a className="btn sm" href={links.account(config.kolaId)} target="_blank" rel="noreferrer">
            Contract on stellar.expert ↗
          </a>
        </>
      }
    >
      <div className="doc-wrap">
        <article className="sheet" aria-label="Receivable note">
          <div className="doc-top">
            <div>
              <div className="doc-co">{supplierName ?? "Supplier"}</div>
              <div className="doc-addr num">{inv.supplier}</div>
            </div>
            <div className="doc-title">
              <h2>Receivable</h2>
              <div className="num">{invoiceRef(inv.id)}</div>
              <div className="num">Issued {date(inv.createdAt)}</div>
              {stamp[inv.status] && (
                <div className={`doc-stamp ${stamp[inv.status]![1]}`}>
                  {stamp[inv.status]![0]}
                  {inv.closedAt ? ` · ${date(inv.closedAt)}` : ""}
                </div>
              )}
            </div>
          </div>
          <div className="doc-parties">
            <div>
              <div className="doc-k">Owed by</div>
              <Link className="link" to={`/buyers/${inv.buyer}`}>{buyerName}</Link>
              <br />
              <span className="muted">
                {profile ? `${profile.registrationId} · ${profile.country}` : "Unregistered"}
              </span>
            </div>
            <div>
              <div className="doc-k">Payable to</div>
              {inv.funder ? <FunderName address={inv.funder} /> : supplierName ?? shortAddress(inv.supplier)}
              <br />
              <span className="muted">{inv.funder ? "Funder, holder of the claim" : "Supplier, until funded"}</span>
            </div>
            <div>
              <div className="doc-k">Payment due</div>
              <span className="num">{date(inv.dueDate)}</span>
              <br />
              <span className="muted">Net {term} · {inv.dueDate > nowSeconds() ? relative(inv.dueDate) : "past due"}</span>
            </div>
          </div>

          <table className="doc-terms">
            <thead>
              <tr>
                <th>Terms</th>
                <th className="r">KUSD</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Face value, owed by the buyer at maturity</td>
                <td className="r">{formatAmount(inv.faceValue)}</td>
              </tr>
              <tr>
                <td>Price to fund, at {bpsToPercent(inv.askBps, 1)} of face</td>
                <td className="r">{q ? formatAmount(q.price) : "—"}</td>
              </tr>
              <tr>
                <td>Kola fee, {bpsToPercent(cfg?.feeBps ?? 50)} of face, from the advance</td>
                <td className="r">{q ? formatAmount(q.fee) : "—"}</td>
              </tr>
              <tr>
                <td>Paid to the supplier when funded</td>
                <td className="r">{q ? formatAmount(q.supplierReceives) : "—"}</td>
              </tr>
              <tr className="total">
                <td>Due on {date(inv.dueDate)}</td>
                <td className="r">{formatAmount(inv.faceValue)}</td>
              </tr>
            </tbody>
          </table>

          <div className="doc-hash">
            <div className="doc-k doc-hash-h">
              <span>Invoice document · SHA-256</span>
              <Link to={`/verify?h=${inv.docHash}`}>Is it locked? Check →</Link>
            </div>
            {inv.docHash}
          </div>
          <VerifyDocument expected={inv.docHash} />

          <div className="doc-sign">
            <div className="doc-sign-slot">
              {inv.confirmedAt !== null && inv.status !== "Rejected" ? (
                <Seal buyer={buyerName} at={inv.confirmedAt} ledger={find("invoice_confirmed")?.ledger} animate={animateSeal} />
              ) : (
                <div className={`seal-empty ${inv.status === "Rejected" ? "bad" : ""}`}>
                  {inv.status === "Rejected" ? "Rejected by buyer" : inv.status === "Cancelled" ? "Withdrawn" : "Awaiting buyer's confirmation"}
                </div>
              )}
            </div>
            <div>
              <div className="doc-k">Buyer's confirmation</div>
              <p className="doc-legal">{legalLine(inv, buyerName)}</p>
            </div>
          </div>

          <div className="doc-foot">
            <span>Kola contract {shortAddress(config.kolaId, 6, 6)} · Stellar testnet</span>
            <span>{funded ? `Funded in ledger ${funded.ledger.toLocaleString("en-US")}` : `Invoice #${inv.id}`}</span>
          </div>

        </article>

        <div>
          <div className="panel">
            <div className="panel-h">
              <h3>On-chain record</h3>
              <StatusLabel status={inv.status} />
            </div>
            <div className="panel-b">
              <dl className="kv">
                <dt>Invoice</dt>
                <dd>#{inv.id}</dd>
                <dt>Supplier</dt>
                <dd><AccountLink address={inv.supplier} /></dd>
                <dt>Buyer</dt>
                <dd><AccountLink address={inv.buyer} /></dd>
                <dt>Funder</dt>
                <dd>{inv.funder ? <AccountLink address={inv.funder} /> : "—"}</dd>
                <dt>Face value</dt>
                <dd>{formatAmount(inv.faceValue)}</dd>
                <dt>Advance</dt>
                <dd>{bpsToPercent(inv.askBps)}</dd>
              </dl>
            </div>
          </div>

          <Actions key={inv.status} inv={inv} />

          <div className="panel">
            <div className="panel-h">
              <h3>History</h3>
              <span className="eyebrow">from contract</span>
            </div>
            <div className="panel-b">
              <Timeline inv={inv} events={mine} buyerName={buyerName} />
            </div>
          </div>

          {record && (
            <div className="panel">
              <div className="panel-h">
                <h3><Link className="link" to={`/buyers/${inv.buyer}`}>{buyerName}</Link></h3>
                <span className={`eyebrow ${profile?.status === "Verified" ? "ok" : ""}`}>{profile?.status ?? "—"}</span>
              </div>
              <div className="panel-b">
                <RecordGrid record={record} />
                <p className="note">
                  {formatAmount(record.volumeRepaid, { decimals: 0 })} KUSD repaid through Kola. Written by the contract on every repayment and default; nobody can edit it.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}

function FunderName({ address }: { address: string }) {
  const name = useName(address);
  return <>{name ?? shortAddress(address)}</>;
}

function legalLine(inv: Invoice, buyer: string): string {
  switch (inv.status) {
    case "Issued":
      return `Waiting for ${buyer} to confirm. Until the buyer signs, this receivable cannot be funded.`;
    case "Confirmed":
      return `${buyer} confirmed this debt from its own verified account. The confirmation cannot be withdrawn. Open to funders until ${date(inv.dueDate)}.`;
    case "Funded":
      return `${buyer} confirmed this debt on-chain and owes the face value to the funder named above on ${date(inv.dueDate)}. Payment goes directly from buyer to funder; Kola never holds it.`;
    case "Repaid":
      return `Settled ${inv.closedAt ? date(inv.closedAt) : ""}. The face value went directly from the payer to the funder.`;
    case "Rejected":
      return `${buyer} rejected this invoice. Its document hash is released and can back a corrected invoice.`;
    case "Cancelled":
      return "The supplier withdrew this invoice before it was funded. Its document hash is released.";
    case "Defaulted":
      return `Unpaid after the due date and grace period. Recorded against ${buyer} permanently. It can still be repaid, which counts as late.`;
  }
}

function useSampleFor(hash: string) {
  const { data } = useQuery({
    queryKey: ["samples"],
    queryFn: async () => (await fetch("/samples/manifest.json")).json() as Promise<Record<string, string>>,
    staleTime: Infinity,
  });
  return data?.[hash] ?? null;
}

function VerifyDocument({ expected }: { expected: string }) {
  const [file, setFile] = useState<HashedFile | null>(null);
  const sample = useSampleFor(expected);
  const match = file ? file.hex === expected : null;
  return (
    <div className="match" style={{ marginTop: 10 }}>
      {sample && match === null && (
        <a className="link mono" href={`/samples/${sample}`} download>
          {sample} ↓
        </a>
      )}
      <DocumentDrop value={file} onChange={setFile} compact prompt={file ? file.name : "Check a copy of the document ↥"} />
      {match === true && <span className="ok mono">✓ MATCHES — this is the document that was registered</span>}
      {match === false && <span className="bad mono">✕ DIFFERENT DOCUMENT — hashes don't match</span>}
    </div>
  );
}

function Timeline({ inv, events, buyerName }: { inv: Invoice; events: KolaEvent[]; buyerName: string }) {
  const { data: cfg } = useConfig();
  const ev = (k: EventKind) => events.find((e) => e.kind === k);
  const link = (k: EventKind) => {
    const e = ev(k);
    return e ? <> · <TxLink hash={e.txHash} /></> : null;
  };
  const items: { t: string; at: number; m: React.ReactNode; cls?: string }[] = [
    { t: "Issued by supplier", at: inv.createdAt, m: <>Document hash locked{link("invoice_created")}</> },
  ];
  if (inv.confirmedAt) items.push({ t: "Confirmed by buyer", at: inv.confirmedAt, m: <>{buyerName}{link("invoice_confirmed")}</> });
  if (inv.status === "Rejected" && inv.closedAt) items.push({ t: "Rejected by buyer", at: inv.closedAt, m: <>Document released{link("invoice_rejected")}</>, cls: "bad" });
  if (inv.status === "Cancelled" && inv.closedAt) items.push({ t: "Withdrawn by supplier", at: inv.closedAt, m: <>Document released{link("invoice_cancelled")}</> });
  if (inv.fundedAt) {
    const f = ev("invoice_funded");
    const sr = f?.data.supplier_receives as bigint | undefined;
    items.push({ t: "Funded", at: inv.fundedAt, m: <>{sr ? `${formatAmount(sr)} to supplier` : "Supplier paid"}{link("invoice_funded")}</> });
  }
  const d = ev("invoice_defaulted");
  if (d || (inv.status === "Defaulted")) items.push({ t: "Marked defaulted", at: d?.at ?? inv.dueDate, m: <>Recorded against the buyer{link("invoice_defaulted")}</>, cls: "bad" });
  if (inv.status === "Repaid" && inv.closedAt) {
    const r = ev("invoice_repaid");
    items.push({ t: r && !r.data.on_time ? "Repaid late" : "Repaid", at: inv.closedAt, m: <>{formatAmount(inv.faceValue)} to funder{link("invoice_repaid")}</> });
  }

  const next: Partial<Record<Invoice["status"], string>> = {
    Issued: `Buyer confirms or rejects`,
    Confirmed: `A funder pays ${inv.askBps / 100}% now`,
    Funded: `Buyer repays ${formatAmount(inv.faceValue)} to funder`,
    Defaulted: "Buyer can still repay, late",
  };
  return (
    <ol className="tl">
      {items.map((i) => (
        <li key={i.t} className={i.cls}>
          <div className="tl-t">
            {i.t} <span title={dateTime(i.at)}>{date(i.at) === date(nowSeconds()) ? clock(i.at) : date(i.at)}</span>
          </div>
          <div className="tl-m">{i.m}</div>
        </li>
      ))}
      {next[inv.status] && (
        <li className="next">
          <div className="tl-t">
            {next[inv.status]} <span>{inv.status === "Funded" ? date(inv.dueDate) : ""}</span>
          </div>
          <div className="tl-m">
            {inv.status === "Funded" && `${relative(inv.dueDate)}. Grace period ${Math.round((cfg?.gracePeriod ?? 0) / 86400)} days after that.`}
            {inv.status === "Confirmed" && `Open until ${date(inv.dueDate)}.`}
          </div>
        </li>
      )}
    </ol>
  );
}

function Actions({ inv }: { inv: Invoice }) {
  const { actor, role, session } = useSession();
  const tx = useTx();
  const { data: cfg } = useConfig();
  const { data: account } = useAccount(actor?.address);
  const [busy, setBusy] = useState(false);
  if (!actor) return null;

  const me = actor.address;
  const now = nowSeconds();
  const q = quote(inv.faceValue, inv.askBps, cfg?.feeBps ?? 50);
  const balance = account?.kusd ?? 0n;
  const act = async (title: string, fn: Parameters<typeof tx.run>[2]) => {
    setBusy(true);
    const ok = await tx.run(title, actor, fn);
    if (!ok) setBusy(false);
  };

  let body: React.ReactNode = null;
  if (inv.status === "Issued" && me === inv.buyer && role === "buyer") {
    body = (
      <>
        <div className="row2">
          <button className="btn" disabled={busy} onClick={() => void act(`Reject ${invoiceRef(inv.id)}`, (s) => kola.reject(s, inv.id))}>Reject</button>
          <button className="btn ink" disabled={busy || inv.dueDate <= now} onClick={() => void act(`Confirm ${invoiceRef(inv.id)}`, (s) => kola.confirm(s, inv.id))}>Confirm</button>
        </div>
        <p className="warn-line">Confirming can't be undone. You will owe {formatAmount(inv.faceValue)} on {date(inv.dueDate)} to whoever funds this invoice.</p>
      </>
    );
  } else if (inv.status === "Confirmed" && role === "funder" && me !== inv.supplier && inv.dueDate > now && q) {
    const y = annualYield(q.price, inv.faceValue, inv.dueDate - now);
    const short = balance < q.price;
    body = (
      <>
        <div className="quote-row"><span>You pay now</span><span className="num">{formatAmount(q.price)}</span></div>
        <div className="quote-row"><span>You receive {date(inv.dueDate)}</span><span className="num">{formatAmount(inv.faceValue)}</span></div>
        <div className="quote-row total"><span>Return</span><span className="num">+{formatAmount(inv.faceValue - q.price)}{y !== null ? ` · ${(y * 100).toFixed(1)}% p.a.` : ""}</span></div>
        <button className="btn kola wide" disabled={busy || short} onClick={() => void act(`Fund ${invoiceRef(inv.id)}`, (s) => kola.fund(s, inv.id))}>
          {short ? `Needs ${formatAmount(q.price)} KUSD` : `Fund for ${formatAmount(q.price)} KUSD`}
        </button>
      </>
    );
  } else if ((inv.status === "Funded" || inv.status === "Defaulted") && (me === inv.buyer || role === "buyer")) {
    const short = balance < inv.faceValue;
    body = (
      <>
        <button className="btn ink wide" disabled={busy || short} onClick={() => void act(`Repay ${invoiceRef(inv.id)}`, (s) => kola.repay(s, inv.id))}>
          {short ? `Needs ${formatAmount(inv.faceValue)} KUSD` : `Repay ${formatAmount(inv.faceValue)} KUSD`}
        </button>
        <p className="warn-line">
          {inv.dueDate >= now ? `Due ${relative(inv.dueDate)}. Paying by then records an on-time repayment.` : "Past due: this will be recorded as a late repayment."}
        </p>
      </>
    );
  } else if ((inv.status === "Issued" || inv.status === "Confirmed") && me === inv.supplier && role === "supplier") {
    body = (
      <>
        <button className="btn wide" disabled={busy} onClick={() => void act(`Withdraw ${invoiceRef(inv.id)}`, (s) => kola.cancel(s, inv.id))}>Withdraw invoice</button>
        <p className="warn-line">Possible until it is funded. The document hash is released.</p>
      </>
    );
  }
  const defaultable = inv.status === "Funded" && cfg && now > inv.dueDate + cfg.gracePeriod;
  if (defaultable) {
    body = (
      <>
        {body}
        <button className="btn wide" disabled={busy} onClick={() => void act(`Record default on ${invoiceRef(inv.id)}`, (s) => kola.markDefaulted(s, inv.id))}>Record default</button>
        <p className="warn-line">Anyone can do this once the grace period has passed. It goes on the buyer's record permanently.</p>
      </>
    );
  }
  if (!body) {
    const hint = hintFor(inv, role, me);
    return hint ? <p className="note" style={{ margin: "14px 2px" }}>{hint}{session.kind === "sandbox" ? " Switch role in the sidebar to act as another party." : ""}</p> : null;
  }
  return (
    <div className="panel">
      <div className="panel-h"><h3>Your move</h3></div>
      <div className="panel-b actions">{body}</div>
    </div>
  );
}

function hintFor(inv: Invoice, role: string, me: string): string | null {
  if (inv.status === "Issued") return me === inv.buyer ? "Switch to the buyer role to confirm or reject." : "Waiting for the buyer.";
  if (inv.status === "Confirmed") return me === inv.supplier ? "Waiting for a funder." : role !== "funder" ? "Switch to the funder role to fund it." : null;
  if (inv.status === "Funded") return "Waiting for the buyer to repay.";
  return null;
}
