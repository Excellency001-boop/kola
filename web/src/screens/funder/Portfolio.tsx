import { useNavigate } from "react-router";
import { Page } from "../Shell";
import { useConfig, useInvoices } from "../../data/queries";
import { useSession } from "../../wallet/session";
import { Amount, Empty, ListState, Figure, Party, StatusLabel } from "../../ui/bits";
import { quote } from "../../lib/quote";
import { invoiceRef } from "../../lib/refs";
import { date, nowSeconds, relative } from "../../lib/time";

export function Portfolio() {
  const { actor } = useSession();
  const navigate = useNavigate();
  const { data: cfg } = useConfig();
  const invoicesQuery = useInvoices();
  const { data: invoices } = invoicesQuery;
  const feeBps = cfg?.feeBps ?? 50;
  const held = (invoices ?? []).filter((i) => i.funder === actor?.address);
  const open = held.filter((i) => i.status === "Funded" || i.status === "Defaulted");
  const closed = held.filter((i) => i.status === "Repaid");
  const price = (i: (typeof held)[number]) => quote(i.faceValue, i.askBps, feeBps)?.price ?? 0n;
  const deployed = open.reduce((s, i) => s + price(i), 0n);
  const expected = open.reduce((s, i) => s + i.faceValue, 0n);
  const earned = closed.reduce((s, i) => s + i.faceValue - price(i), 0n);
  const now = nowSeconds();

  return (
    <Page crumbs={<b>Portfolio</b>}>
      <div className="head-row">
        <div>
          <h1>Portfolio</h1>
          <p className="sub">Invoices you hold. Buyers pay you directly; nothing sits in Kola.</p>
        </div>
      </div>
      <div className="figures">
        <Figure k="Deployed" v={<Amount value={deployed} split />} n={`${open.length} open invoices`} />
        <Figure k="Expected back" v={<Amount value={expected} split />} n={`+${((Number(expected - deployed) / Math.max(1, Number(deployed))) * 100).toFixed(2)}% on deployed`} />
        <Figure k="Earned, settled" v={<Amount value={earned} split />} n={`${closed.length} repaid`} />
        <Figure k="Overdue" v={String(open.filter((i) => i.dueDate < now).length)} n="past due date" />
      </div>
      <table>
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Buyer</th>
            <th className="r">Paid</th>
            <th className="r">Face</th>
            <th className="r">Due</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {held.map((i) => (
            <tr key={i.id} className="row" onClick={() => navigate(`/invoice/${i.id}`)}>
              <td className="num">{invoiceRef(i.id)}</td>
              <td><Party address={i.buyer} /></td>
              <td className="r"><Amount value={price(i)} /></td>
              <td className="r"><Amount value={i.faceValue} /></td>
              <td className="r num nowrap">
                {date(i.dueDate)}
                <div className="cell-2">{i.status === "Repaid" ? "settled" : relative(i.dueDate)}</div>
              </td>
              <td><StatusLabel status={i.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {held.length === 0 && (
        <ListState
          query={invoicesQuery}
          empty={<Empty title="No positions yet">Fund a confirmed invoice and it will be tracked here until the buyer repays.</Empty>}
        />
      )}
    </Page>
  );
}
