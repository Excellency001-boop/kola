import { useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";
import { useNavigate, useParams, Link } from "react-router";
import { Page } from "./Shell";
import { useBuyerRegistry, type BuyerEntry } from "../data/buyers";
import { useBuyerProfile, useBuyerRecord, useEvents, useInvoices } from "../data/queries";
import { creditSummary, daysOverdue } from "../lib/credit";
import { formatAmount } from "../lib/money";
import { date } from "../lib/time";
import { invoiceRef } from "../lib/refs";
import { shortAddress } from "../lib/address";
import { useNow } from "../lib/useNow";
import { config, links } from "../config";
import { Copy, Empty, Figure, ListState, RecordBars, RecordGrid, TxLink, recordSummary } from "../ui/bits";
import { PaymentChart, PaymentTable } from "../ui/PaymentChart";
import type { BuyerRecord } from "../contract/kola";

const settledCount = (r: BuyerRecord) => r.repaidOnTime + r.repaidLate + r.defaulted;

function onTimeText(r: BuyerRecord): string {
  const n = settledCount(r);
  return n ? `${Math.round((r.repaidOnTime / n) * 100)}%` : "—";
}

/* ------------------------------------------------------------------ */
/* Directory                                                           */
/* ------------------------------------------------------------------ */

export function Buyers() {
  const query = useBuyerRegistry();
  const { data: buyers } = query;
  const { data: invoices } = useInvoices();
  const navigate = useNavigate();
  const now = useNow();
  const [show, setShow] = useState<"history" | "all">("history");
  const all = buyers ?? [];
  // Track record first: settled invoices, then volume, then confirmations.
  const ranked = [...all].sort(
    (a, b) =>
      settledCount(b.record) - settledCount(a.record) ||
      Number(b.record.volumeRepaid - a.record.volumeRepaid) ||
      b.record.confirmed - a.record.confirmed ||
      a.profile.name.localeCompare(b.profile.name),
  );
  const withHistory = ranked.filter((b) => b.record.confirmed + b.record.rejected > 0);
  const rows = show === "history" ? withHistory : ranked;
  const verified = all.filter((b) => b.profile.status === "Verified");
  const totals = all.reduce(
    (t, b) => ({
      confirmed: t.confirmed + b.record.confirmed,
      onTime: t.onTime + b.record.repaidOnTime,
      settled: t.settled + settledCount(b.record),
      volume: t.volume + b.record.volumeRepaid,
    }),
    { confirmed: 0, onTime: 0, settled: 0, volume: 0n },
  );
  const owed = (b: BuyerEntry) => creditSummary(invoices ?? [], b.address, now).outstanding;

  return (
    <Page crumbs={<b>Buyer records</b>}>
      <div className="head-row">
        <div>
          <h1>Buyer records</h1>
          <p className="sub">
            Every buyer on Kola carries a payment record that only the contract writes: each confirmation, each repayment on time or
            late, each default. Funders price from it. A company that pays on time builds trade credit it can show anyone.
          </p>
        </div>
      </div>

      <div className="figures">
        <Figure k="Verified buyers" v={buyers ? verified.length : "…"} n={buyers ? `${all.length - verified.length} pending or suspended` : null} />
        <Figure k="Invoices confirmed" v={buyers ? totals.confirmed : "…"} n="debts acknowledged on-chain" />
        <Figure k="Paid by the due date" v={buyers ? (totals.settled ? `${Math.round((totals.onTime / totals.settled) * 100)}%` : "—") : "…"} n={buyers ? `${totals.onTime} of ${totals.settled} settled` : null} />
        <Figure k="Repaid through Kola" v={buyers ? <>{formatAmount(totals.volume, { decimals: 0 })} <small>KUSD</small></> : "…"} />
      </div>

      <div className="filters">
        <div className="seg">
          <button aria-pressed={show === "history"} onClick={() => setShow("history")}>With history · {withHistory.length}</button>
          <button aria-pressed={show === "all"} onClick={() => setShow("all")}>All · {all.length}</button>
        </div>
        <span className="cell-2">Ordered by track record: settled invoices, then volume repaid.</span>
      </div>

      <table>
        <thead>
          <tr>
            <th>Buyer</th>
            <th>Registry</th>
            <th>Record</th>
            <th className="r">On time</th>
            <th className="r">Repaid</th>
            <th className="r">Owed now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.address} className="row" onClick={() => navigate(`/buyers/${b.address}`)}>
              <td>
                <Link to={`/buyers/${b.address}`} onClick={(e) => e.stopPropagation()}>{b.profile.name}</Link>
                <div className="cell-2 num">{b.profile.registrationId} · {b.profile.country}</div>
              </td>
              <td><RegistryStatus status={b.profile.status} /></td>
              <td>
                <RecordBars record={b.record} />
                <span className="cell-2">{recordSummary(b.record)}</span>
              </td>
              <td className="r num">{onTimeText(b.record)}</td>
              <td className="r num">{formatAmount(b.record.volumeRepaid, { decimals: 0 })}</td>
              <td className="r num">{formatAmount(owed(b), { decimals: 0 })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {all.length === 0 && (
        <ListState
          query={query}
          empty={<Empty title="No buyers yet">Buyers appear here once Kola registers them.</Empty>}
        />
      )}
      <p className="note" style={{ marginTop: 14, maxWidth: 680 }}>
        The contract has no list function, so this page finds buyers through registry events and invoices, then reads each profile and
        record from contract storage.
      </p>
    </Page>
  );
}

function RegistryStatus({ status }: { status: "Pending" | "Verified" | "Suspended" }) {
  const cls = status === "Verified" ? "funded" : status === "Suspended" ? "defaulted" : "issued";
  return <span className={`st ${cls}`}>{status}</span>;
}

/* ------------------------------------------------------------------ */
/* One buyer's record                                                  */
/* ------------------------------------------------------------------ */

export function BuyerFile() {
  const param = useParams().address ?? "";
  const valid = StrKey.isValidEd25519PublicKey(param) || StrKey.isValidContract(param);
  const address = valid ? param : "";
  const { data: profile, isLoading } = useBuyerProfile(address);
  const { data: record } = useBuyerRecord(address);
  const { data: invoices } = useInvoices();
  const { data: events } = useEvents();
  const now = useNow();

  if (!valid)
    return (
      <Page crumbs={<><Link to="/buyers">Buyer records</Link> / <b>Unknown</b></>}>
        <Empty title="That isn’t a Stellar address" action={<Link className="btn" to="/buyers">All buyer records</Link>}>
          Buyer records live at an account address, which starts with G or C and is 56 characters long.
        </Empty>
      </Page>
    );
  if (isLoading) return <Page crumbs={<b>Buyer record</b>}><span className="skel" style={{ width: 260 }} /></Page>;
  if (!profile)
    return (
      <Page crumbs={<><Link to="/buyers">Buyer records</Link> / <b>{shortAddress(address)}</b></>}>
        <Empty title="Not a Kola buyer">The contract has no buyer profile for {shortAddress(address, 6, 6)}.</Empty>
      </Page>
    );

  const credit = creditSummary(invoices ?? [], address, now);
  const registered = events?.find((e) => e.kind === "buyer_registered" && e.party === address);
  const accepted = events?.find((e) => e.kind === "buyer_verified" && e.party === address);
  const median = credit.medianDays;
  const cli = `stellar contract invoke --network testnet --id ${config.kolaId} --source-account ${config.relayer} --send no -- buyer_record --buyer ${address}`;

  return (
    <Page crumbs={<><Link to="/buyers">Buyer records</Link> / <b>{profile.name}</b></>}>
      <div className="bfile">
        <div className="bfile-main">
          <div className="bfile-top">
            <div>
              <div className="eyebrow">Trade credit record · Kola</div>
              <h1 className="bfile-name">{profile.name}</h1>
              <div className="bfile-id mono">
                {profile.registrationId} · {profile.country} ·{" "}
                <a className="link" href={links.account(address)} target="_blank" rel="noreferrer" title={address}>{shortAddress(address, 6, 6)}</a>{" "}
                <Copy text={address} />
              </div>
            </div>
            <span className={`doc-stamp ${profile.status === "Verified" ? "ok" : profile.status === "Suspended" ? "bad" : "muted"}`}>
              {profile.status}{profile.verifiedAt ? ` · ${date(profile.verifiedAt)}` : ""}
            </span>
          </div>

          <div className="figures">
            <Figure
              k="Paid by the due date"
              v={record ? onTimeText(record) : "…"}
              n={record ? `${record.repaidOnTime} of ${settledCount(record)} settled` : null}
            />
            <Figure
              k="Typical timing"
              v={median == null ? "—" : median === 0 ? "on the day" : `${Math.abs(median)}d ${median < 0 ? "early" : "late"}`}
              n="median, paid invoices"
            />
            <Figure k="Repaid through Kola" v={record ? <>{formatAmount(record.volumeRepaid, { decimals: 0 })} <small>KUSD</small></> : "…"} />
            <Figure
              k="Owed to funders now"
              v={<>{formatAmount(credit.outstanding, { decimals: 0 })} <small>KUSD</small></>}
              n={
                credit.overdue.length
                  ? `${credit.overdue.length} past due, unpaid`
                  : credit.nextDue
                    ? `next due ${date(credit.nextDue)}`
                    : "nothing due"
              }
            />
          </div>

          <div className="section-h">
            <span>Payment timing, by due date</span>
            <span>{credit.payments.length} settled or defaulted</span>
          </div>
          {credit.payments.length > 0 ? (
            <>
              <PaymentChart payments={credit.payments} />
              <PaymentTable payments={credit.payments} />
            </>
          ) : (
            <Empty title="No repayments yet">
              {invoices ? "Bars appear here as funded invoices fall due and are repaid." : "Reading invoices from the contract…"}
            </Empty>
          )}

          {credit.overdue.length + credit.upcoming.length > 0 && (
            <>
              <div className="section-h" style={{ marginTop: 28 }}>
                <span>{credit.overdue.length ? "Funded and unpaid" : "Funded, not yet due"}</span>
                <span>{formatAmount([...credit.overdue, ...credit.upcoming].reduce((s, i) => s + i.faceValue, 0n))} KUSD</span>
              </div>
              <table className="ptable">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th className="r">Face value</th>
                    <th>Due</th>
                    <th className="r">When</th>
                  </tr>
                </thead>
                <tbody>
                  {credit.overdue.map((i) => (
                    <tr key={i.id}>
                      <td className="num"><Link className="link" to={`/invoice/${i.id}`}>{invoiceRef(i.id)}</Link></td>
                      <td className="r num">{formatAmount(i.faceValue)}</td>
                      <td className="num">{date(i.dueDate)}</td>
                      <td className="r timing defaulted">{plural(daysOverdue(i.dueDate, now), "day")} overdue</td>
                    </tr>
                  ))}
                  {credit.upcoming.map((i) => (
                    <tr key={i.id}>
                      <td className="num"><Link className="link" to={`/invoice/${i.id}`}>{invoiceRef(i.id)}</Link></td>
                      <td className="r num">{formatAmount(i.faceValue)}</td>
                      <td className="num">{date(i.dueDate)}</td>
                      <td className="r cell-2">in {plural(Math.max(1, Math.ceil((i.dueDate - now) / 86_400)), "day")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>

        <aside>
          <div className="panel">
            <div className="panel-h">
              <h3>The record, as the contract keeps it</h3>
            </div>
            <div className="panel-b">
              {record ? <RecordGrid record={record} /> : <span className="skel" />}
              <p className="note">
                {record ? `${record.confirmed} invoices confirmed. ` : ""}Only the contract changes these numbers, when the buyer confirms,
                rejects or repays, or when an invoice is marked defaulted. There is no function to edit them, and a default stays even
                after a late repayment.
              </p>
            </div>
          </div>

          <div className="panel">
            <div className="panel-h">
              <h3>Identity</h3>
              <span className="eyebrow">two signatures</span>
            </div>
            <div className="panel-b">
              <ol className="tl">
                <li>
                  <div className="tl-t">Registered by Kola <span>{date(profile.registeredAt)}</span></div>
                  <div className="tl-m">Name, registration number and country recorded by the admin{registered && <> · <TxLink hash={registered.txHash} /></>}</div>
                </li>
                <li className={profile.verifiedAt ? "" : "next"}>
                  <div className="tl-t">Accepted by the buyer <span>{profile.verifiedAt ? date(profile.verifiedAt) : "waiting"}</span></div>
                  <div className="tl-m">
                    Signed from the buyer&rsquo;s own address, proving it holds the key{accepted && <> · <TxLink hash={accepted.txHash} /></>}
                  </div>
                </li>
              </ol>
            </div>
          </div>

          <div className="panel">
            <div className="panel-h">
              <h3>The read</h3>
              <Copy text={cli} label="Copy CLI" />
            </div>
            <p className="note panel-b">
              Everything on this page comes from contract storage over Stellar RPC: <span className="mono">buyer_profile</span>,{" "}
              <span className="mono">buyer_record</span> and the buyer&rsquo;s invoices. The CLI command returns the same record.
            </p>
          </div>
        </aside>
      </div>
    </Page>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
