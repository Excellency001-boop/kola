import { useNavigate } from "react-router";
import { Page } from "../Shell";
import { useInvoices } from "../../data/queries";
import { useSession } from "../../wallet/session";
import { Amount, Empty, ListState, Figure, Party, StatusLabel } from "../../ui/bits";
import { invoiceRef } from "../../lib/refs";
import { date, nowSeconds, relative } from "../../lib/time";

export function Payables() {
  const { actor } = useSession();
  const navigate = useNavigate();
  const invoicesQuery = useInvoices();
  const { data: invoices } = invoicesQuery;
  const mine = (invoices ?? []).filter((i) => i.buyer === actor?.address && i.status !== "Issued");
  const open = mine.filter((i) => i.status === "Funded" || i.status === "Defaulted" || i.status === "Confirmed");
  const sum = (l: typeof mine) => l.reduce((s, i) => s + i.faceValue, 0n);
  const now = nowSeconds();
  const in30 = open.filter((i) => i.dueDate - now < 30 * 86400);
  const overdue = open.filter((i) => i.dueDate < now);

  return (
    <Page crumbs={<b>Payables</b>}>
      <div className="head-row">
        <div>
          <h1>Payables</h1>
          <p className="sub">Invoices you have confirmed. Repay each one on its due date, straight to whoever holds it.</p>
        </div>
      </div>
      <div className="figures three">
        <Figure k="Outstanding" v={<Amount value={sum(open)} split />} n={`${open.length} invoices`} />
        <Figure k="Due within 30 days" v={<Amount value={sum(in30)} split />} n={`${in30.length} invoices`} />
        <Figure k="Overdue" v={<Amount value={sum(overdue)} split />} n={overdue.length ? "Pay now to limit the damage to your record" : "None"} />
      </div>
      <table>
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Supplier</th>
            <th>Holder</th>
            <th className="r">Amount</th>
            <th className="r">Due</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {mine.map((i) => (
            <tr key={i.id} className="row" onClick={() => navigate(`/invoice/${i.id}`)}>
              <td className="num">{invoiceRef(i.id)}</td>
              <td><Party address={i.supplier} /></td>
              <td>{i.funder ? <Party address={i.funder} /> : <span className="muted">Not funded yet</span>}</td>
              <td className="r"><Amount value={i.faceValue} /></td>
              <td className="r num nowrap">
                {date(i.dueDate)}
                <div className="cell-2">{relative(i.dueDate)}</div>
              </td>
              <td><StatusLabel status={i.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {mine.length === 0 && <ListState query={invoicesQuery} empty={<Empty title="No payables">Invoices you confirm will be listed here.</Empty>} />}
    </Page>
  );
}
