import { Link } from "react-router";
import { Page } from "./Shell";
import { useEvents, useInvoices } from "../data/queries";
import { describeEvent } from "./activityText";
import { invoiceRef } from "../lib/refs";
import { clock, date, nowSeconds } from "../lib/time";
import { Amount, Empty, ListState, Party, StatusLabel, TxLink, unreachable } from "../ui/bits";

export function Activity() {
  const eventsQuery = useEvents();
  const { data: events, isLoading } = eventsQuery;
  const { data: invoices } = useInvoices();
  const list = [...(events ?? [])].reverse();
  const today = date(nowSeconds());
  return (
    <Page crumbs={<b>Activity</b>}>
      <div className="head-row">
        <div>
          <h1>Activity</h1>
          <p className="sub">
            Every state change on the Kola contract, read from its events. Stellar RPC keeps about a week of them; older ones come from an
            archive in the repository. Each row links to its transaction.
          </p>
        </div>
      </div>
      <div className="two">
        <div>
          <ul className="feed">
            {isLoading && !unreachable(eventsQuery) && <li><span className="skel" style={{ width: "70%" }} /></li>}
            {list.map((e) => (
              <li key={e.key}>
                <span className="when" title={`Ledger ${e.ledger}`}>{date(e.at) === today ? clock(e.at) : date(e.at)}</span>
                <span className="num">{e.invoiceId ? <Link className="link" to={`/invoice/${e.invoiceId}`}>{invoiceRef(e.invoiceId)}</Link> : <span className="muted">registry</span>}</span>
                <span>
                  <span className="what">{describeEvent(e).short}</span>
                  <span className="muted"> · {describeEvent(e).long}</span>
                  {e.party && <div className="cell-2"><Party address={e.party} sub={null} /></div>}
                </span>
                <span className="r"><TxLink hash={e.txHash} /></span>
              </li>
            ))}
          </ul>
          {eventsQuery.isError && list.length > 0 && (
            <p className="note" style={{ marginTop: 14 }}>Stellar RPC isn’t answering, so the newest events may be missing. Trying again.</p>
          )}
          {list.length === 0 && (
            <ListState
              query={eventsQuery}
              loading={null}
              empty={<Empty title="No events yet">Each change to an invoice or a buyer appears here with its transaction.</Empty>}
            />
          )}
        </div>
        <div>
          <div className="section-h"><span>All invoices</span><span>{invoices?.length ?? "…"}</span></div>
          <table>
            <tbody>
              {(invoices ?? []).slice(0, 14).map((i) => (
                <tr key={i.id}>
                  <td className="num"><Link className="link" to={`/invoice/${i.id}`}>{invoiceRef(i.id)}</Link></td>
                  <td className="r"><Amount value={i.faceValue} /></td>
                  <td className="r"><StatusLabel status={i.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Page>
  );
}
