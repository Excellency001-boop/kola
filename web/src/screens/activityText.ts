import type { KolaEvent } from "../contract/events";
import { formatAmount } from "../lib/money";

/** Plain-language text for each contract event. */
export function describeEvent(e: KolaEvent): { short: string; long: string } {
  const amount = (k: string) => (typeof e.data[k] === "bigint" ? formatAmount(e.data[k] as bigint) : "");
  switch (e.kind) {
    case "invoice_created":
      return { short: "Created", long: `Invoice issued for ${amount("face_value")}` };
    case "invoice_confirmed":
      return { short: "Buyer confirmed", long: "Buyer confirmed the invoice on-chain" };
    case "invoice_rejected":
      return { short: "Buyer rejected", long: "Buyer rejected the invoice; its document is free again" };
    case "invoice_cancelled":
      return { short: "Cancelled", long: "Supplier withdrew the invoice" };
    case "invoice_funded":
      return { short: "Funded", long: `Funded: ${amount("supplier_receives")} to supplier, ${amount("fee")} fee` };
    case "invoice_repaid":
      return {
        short: e.data.on_time ? "Repaid on time" : "Repaid late",
        long: `${amount("amount")} repaid to the funder${e.data.on_time ? ", on time" : ", after the due date"}`,
      };
    case "invoice_defaulted":
      return { short: "Defaulted", long: "Marked defaulted after the grace period" };
    case "buyer_registered":
      return { short: "Buyer registered", long: `Registered ${String(e.data.name ?? "a buyer")}` };
    case "buyer_verified":
      return { short: "Buyer verified", long: "Buyer accepted its registration from its own wallet" };
    case "buyer_suspended":
      return { short: "Buyer suspended", long: "Buyer suspended from new business" };
    case "config_updated":
      return { short: "Settings changed", long: "Fee, treasury or grace period changed" };
    case "pause_changed":
      return { short: e.data.paused ? "Paused" : "Unpaused", long: e.data.paused ? "New business paused" : "New business resumed" };
  }
}
