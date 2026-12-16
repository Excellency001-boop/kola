import { Link, useNavigate } from "react-router";
import { Page } from "../Shell";
import { useEvents, useInvoices } from "../../data/queries";
import { useSession } from "../../wallet/session";
import { Amount, Empty, ListState, unreachable, Figure, Party, SkeletonRows, StatusLabel, TxLink } from "../../ui/bits";
import { invoiceRef } from "../../lib/refs";
import { bpsToPercent } from "../../lib/money";
import { date, relative } from "../../lib/time";
import { describeEvent } from "../activityText";
import type { Invoice } from "../../contract/kola";

const sum = (list: Invoice[]) => list.reduce((s, i) => s + i.faceValue, 0n);

export function Receivables() {
  const { actor } = useSession();
  const navigate = useNavigate();
  const invoicesQuery = useInvoices();
  const { data: invoices, isLoading } = invoicesQuery;
  const { data: events } = useEvents();
  const mine = (invoices ?? []).filter((i) => i.supplier === actor?.address);
  const by = (s: Invoice["status"]) => mine.filter((i) => i.status === s);
  const lastEvent = (id: number) => [...(events ?? [])].reverse().find((e) => e.invoiceId === id);
  const funded = mine.filter((i) => i.fundedAt !== null);

  return (
    <Page crumbs={<b>Receivables</b>}>
      <div className="head-row">
        <div>
          <h1>Receivables</h1>
          <p className="sub">
            Invoices you have issued on Kola. A buyer must confirm an invoice on-chain before any funder can pay you for it.
          </p>
        </div>
        <Link className="btn ink" to="/supplier/new">
          New invoice
        </Link>
      </div>

      <div className="figures">
        <Figure k="Awaiting buyer" v={<Amount value={sum(by("Issued"))} split />} n={`${by("Issued").length} invoices`} />
        <Figure
          k="Confirmed, not funded"
          v={<Amount value={sum(by("Confirmed"))} split />}
          n={`${by("Confirmed").length} · open to funders`}
        />
        <Figure
          k="Funded, buyer yet to repay"
          v={<Amount value={sum([...by("Funded"), ...by("Defaulted")])} split />}
          n={`${by("Funded").length + by("Defaulted").length} invoices`}
        />
        <Figure k="Paid early through Kola" v={<Amount value={sum(funded)} split />} n={`face value of ${funded.length} invoices`} />
      </div>

      <table>
        <thead>
          <tr>
            <th style={{ width: 96 }}>Invoice</th>
            <th>Buyer</th>
            <th className="r">Face value</th>
            <th className="r">Advance</th>
            <th className="r">Due</th>
            <th style={{ width: 120 }}>Status</th>
            <th style={{ width: 250 }}>Last on-chain event</th>
          </tr>
        </thead>
        <tbody>
          {isLoading && !unreachable(invoicesQuery) && <SkeletonRows cols={7} />}
          {mine.map((inv) => {
            const ev = lastEvent(inv.id);
            return (
              <tr key={inv.id} className="row" onClick={() => navigate(`/invoice/${inv.id}`)}>
                <td className="num">{invoiceRef(inv.id)}</td>
                <td>
                  <Party address={inv.buyer} />
                </td>
                <td className="r num">
                  <Amount value={inv.faceValue} />
                </td>
                <td className="r num">{bpsToPercent(inv.askBps, 1)}</td>
                <td className="r num nowrap">{date(inv.dueDate)}</td>
                <td>
                  <StatusLabel status={inv.status} />
                </td>
                <td>
                  {ev ? (
                    <>
                      {describeEvent(ev).short} · <TxLink hash={ev.txHash} />
                      <div className="cell-2">{relative(ev.at)}</div>
                    </>
                  ) : (
                    <span className="cell-2">Created {relative(inv.createdAt)}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {mine.length === 0 && (
        <ListState
          query={invoicesQuery}
          loading={null}
          empty={
            <Empty
              title="No invoices yet"
              action={
                <Link className="btn ink" to="/supplier/new">
                  Issue your first invoice
                </Link>
              }
            >
              Issue an invoice to a verified buyer. Once they confirm it, funders can pay you today.
            </Empty>
          }
        />
      )}
    </Page>
  );
}
