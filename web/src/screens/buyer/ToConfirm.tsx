import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Page } from "../Shell";
import { useBuyerProfile, useBuyerRecord, useEvents, useInvoices } from "../../data/queries";
import { useSession } from "../../wallet/session";
import { useTx } from "../../ui/tx";
import { kola, type Invoice } from "../../contract/kola";
import { callSandbox } from "../../wallet/setup";
import { toKolaError } from "../../contract/errors";
import { Amount, Empty, ListState, Party, RecordGrid, TxLink } from "../../ui/bits";
import { DocumentDrop, type HashedFile } from "../../ui/DocumentDrop";
import { invoiceRef } from "../../lib/refs";
import { formatAmount } from "../../lib/money";
import { date, relative, shortDate } from "../../lib/time";

export function ToConfirm() {
  const { actor } = useSession();
  const me = actor?.address;
  const { data: profile, isLoading: loadingProfile } = useBuyerProfile(me);
  const { data: record } = useBuyerRecord(me);
  const invoicesQuery = useInvoices();
  const { data: invoices } = invoicesQuery;
  const { data: events } = useEvents();
  const pending = (invoices ?? []).filter((i) => i.buyer === me && i.status === "Issued");
  const upcoming = (invoices ?? [])
    .filter((i) => i.buyer === me && (i.status === "Funded" || i.status === "Defaulted" || i.status === "Confirmed"))
    .sort((a, b) => a.dueDate - b.dueDate);
  const regEvent = [...(events ?? [])].reverse().find((e) => e.kind === "buyer_registered" && e.party === me);
  const verEvent = [...(events ?? [])].reverse().find((e) => e.kind === "buyer_verified" && e.party === me);

  return (
    <Page crumbs={<b>To confirm</b>}>
      <div className="head-row">
        <div>
          <h1>Invoices to confirm</h1>
          <p className="sub">
            Suppliers have issued these to {profile?.name ?? "you"}. Confirm only what you received and agree to pay; reject anything you don't recognise.
          </p>
        </div>
      </div>

      {!loadingProfile && <Registration status={profile?.status ?? null} name={profile?.name} regId={profile?.registrationId} country={profile?.country} regTx={regEvent?.txHash} verTx={verEvent?.txHash} verifiedAt={profile?.verifiedAt ?? null} />}

      <div className="two">
        <div>
          <div className="section-h">
            <span>Awaiting your decision</span>
            <span>{pending.length}</span>
          </div>
          {pending.map((inv) => (
            <Request key={inv.id} inv={inv} canConfirm={profile?.status === "Verified"} />
          ))}
          {pending.length === 0 && (
            <ListState
              query={invoicesQuery}
              empty={<Empty title="Nothing to confirm">New invoices from your suppliers will appear here as soon as they're issued.</Empty>}
            />
          )}
        </div>

        <div>
          <div className="section-h">
            <span>Your record on Kola</span>
            <span>public</span>
          </div>
          <div className="panel">
            <div className="panel-b">
              {record && <RecordGrid record={record} />}
              <p className="note">Funders see this before they price your suppliers' invoices. Paying on time makes your suppliers' cash cheaper.</p>
            </div>
          </div>
          <div className="section-h" style={{ marginTop: 22 }}>
            <span>Coming due</span>
            <span>{upcoming.length}</span>
          </div>
          <table>
            <tbody>
              {upcoming.slice(0, 6).map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={`/invoice/${i.id}`}>
                      <Party address={i.supplier} sub={invoiceRef(i.id)} />
                    </Link>
                  </td>
                  <td className="r num">
                    <Amount value={i.faceValue} />
                    <div className={`cell-2 ${i.status === "Defaulted" ? "bad" : ""}`}>{i.status === "Defaulted" ? "overdue" : shortDate(i.dueDate)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {upcoming.length === 0 && <p className="note">Nothing outstanding.</p>}
        </div>
      </div>
    </Page>
  );
}

function Registration(p: {
  status: "Pending" | "Verified" | "Suspended" | null;
  name?: string;
  regId?: string;
  country?: string;
  regTx?: string;
  verTx?: string;
  verifiedAt: number | null;
}) {
  const { actor, session } = useSession();
  const tx = useTx();
  const qc = useQueryClient();
  const [company, setCompany] = useState(session.kind === "sandbox" ? session.names.buyer : session.kind === "passkey" ? session.name : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (p.status === "Verified")
    return (
      <div className="callout ok">
        <span className="tag">Verified buyer</span>
        <span className="note">
          {p.regId} · {p.country}
        </span>
        <span className="note">Registered by Kola{p.regTx && <> · <TxLink hash={p.regTx} /></>}</span>
        <span className="note">Accepted from this wallet{p.verTx ? <> · <TxLink hash={p.verTx} /></> : p.verifiedAt ? ` · ${date(p.verifiedAt)}` : ""}</span>
      </div>
    );
  if (p.status === "Pending")
    return (
      <div className="callout warn">
        <span className="tag">One step left</span>
        <span className="grow note">
          Kola registered <strong>{p.name}</strong> ({p.regId}) at this address. Accept it from this wallet to prove you control it. Until then suppliers can't invoice you.
        </span>
        <button
          className="btn ink"
          disabled={busy || !actor}
          onClick={async () => {
            setBusy(true);
            await tx.run("Accept buyer registration", actor!, (s) => kola.acceptRegistration(s));
            setBusy(false);
          }}
        >
          Accept registration
        </button>
      </div>
    );
  if (p.status === "Suspended")
    return (
      <div className="callout bad">
        <span className="tag">Suspended</span>
        <span className="note">You can't confirm new invoices. You can still repay and reject.</span>
      </div>
    );
  return (
    <div className="callout">
      <span className="tag">Not registered</span>
      <span className="grow note">
        Buyers are onboarded by Kola after a company check. On testnet the sandbox desk does it instantly and marks it SANDBOX.
        {error && <span className="bad"> {error}</span>}
      </span>
      <input className="input callout-input" placeholder="Company name" value={company} onChange={(e) => setCompany(e.target.value)} />
      <button
        className="btn ink"
        disabled={busy || company.trim().length < 2 || !actor}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await callSandbox({ action: "onboard-buyer", address: actor!.address, name: company });
            // Show "Accept registration" now rather than at the next poll.
            await qc.invalidateQueries();
          } catch (err) {
            setError(toKolaError(err).message);
          }
          setBusy(false);
        }}
      >
        {busy ? "Registering…" : "Request onboarding"}
      </button>
    </div>
  );
}

function Request({ inv, canConfirm }: { inv: Invoice; canConfirm: boolean }) {
  const { actor } = useSession();
  const tx = useTx();
  const [doc, setDoc] = useState<HashedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const match = doc ? doc.hex === inv.docHash : null;
  const act = async (title: string, fn: Parameters<typeof tx.run>[2]) => {
    setBusy(true);
    const ok = await tx.run(title, actor!, fn);
    if (!ok) setBusy(false);
  };
  return (
    <div className="req">
      <div className="req-l">
        <div className="req-top">
          <div>
            <Link to={`/invoice/${inv.id}`}>
              <Party address={inv.supplier} sub={null} /> <span className="muted">· {invoiceRef(inv.id)}</span>
            </Link>
          </div>
          <div className="req-amt">{formatAmount(inv.faceValue)}</div>
        </div>
        <div className="req-facts">
          <div><div className="doc-k">Issued</div><span className="num">{date(inv.createdAt)}</span></div>
          <div><div className="doc-k">Due</div><span className="num">{date(inv.dueDate)}</span></div>
          <div><div className="doc-k">Received</div><span className="num">{relative(inv.createdAt)}</span></div>
          <div><div className="doc-k">Document</div><span className="num" title={inv.docHash}>{inv.docHash.slice(0, 8)}…</span></div>
        </div>
        <div className="match">
          <DocumentDrop value={doc} onChange={setDoc} compact prompt={doc ? doc.name : "Check against your copy ↥"} />
          {match === true && <span className="ok mono">✓ SAME DOCUMENT</span>}
          {match === false && <span className="bad mono">✕ DOESN'T MATCH YOUR COPY</span>}
          {match === null && <span className="muted">Drop the PDF the supplier sent you to compare hashes.</span>}
        </div>
      </div>
      <div className="req-r">
        <div className="btn-row">
          <button className="btn" disabled={busy} onClick={() => void act(`Reject ${invoiceRef(inv.id)}`, (s) => kola.reject(s, inv.id))}>Reject</button>
          <button className="btn ink" disabled={busy || !canConfirm || match === false} onClick={() => void act(`Confirm ${invoiceRef(inv.id)}`, (s) => kola.confirm(s, inv.id))}>Confirm</button>
        </div>
        <div className="warn-line">
          Confirming can't be undone. You will owe {formatAmount(inv.faceValue)} on {shortDate(inv.dueDate)} to whoever funds this invoice.
        </div>
      </div>
    </div>
  );
}
