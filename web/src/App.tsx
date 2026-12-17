import { Navigate, Route, Routes } from "react-router";
import { Shell } from "./screens/Shell";
import { Start } from "./screens/Start";
import { Receivables } from "./screens/supplier/Receivables";
import { NewInvoice } from "./screens/supplier/NewInvoice";
import { ToConfirm } from "./screens/buyer/ToConfirm";
import { Payables } from "./screens/buyer/Payables";
import { Market } from "./screens/funder/Market";
import { Portfolio } from "./screens/funder/Portfolio";
import { InvoiceDetail } from "./screens/InvoiceDetail";
import { Activity } from "./screens/Activity";
import { Verify } from "./screens/Verify";
import { BuyerFile, Buyers } from "./screens/Buyers";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Start />} />
      <Route element={<Shell />}>
        <Route path="/supplier" element={<Receivables />} />
        <Route path="/supplier/new" element={<NewInvoice />} />
        <Route path="/buyer" element={<ToConfirm />} />
        <Route path="/buyer/payables" element={<Payables />} />
        <Route path="/funder" element={<Market />} />
        <Route path="/funder/portfolio" element={<Portfolio />} />
        <Route path="/invoice/:id" element={<InvoiceDetail />} />
        <Route path="/activity" element={<Activity />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/buyers" element={<Buyers />} />
        <Route path="/buyers/:address" element={<BuyerFile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
