import { describe, expect, it } from "vitest";
import { config } from "../config";
import { decode, fromArchive } from "./events";
import archive from "./history.json";

const events = fromArchive(archive, config.kolaId).map(decode);

describe("event archive", () => {
  it("covers the contract from its first event, in order", () => {
    expect(events[0]?.kind).toBe("buyer_registered");
    expect(events[0]?.data.name).toBe("Mainland Foods Ltd");
    const ledgers = events.map((e) => e!.ledger);
    expect(ledgers).toEqual([...ledgers].sort((a, b) => a - b));
  });

  it("has a creation event for every invoice, with no gap in the numbering", () => {
    const created = events.filter((e) => e?.kind === "invoice_created").map((e) => e!.invoiceId);
    expect(created).toEqual(created.map((_, i) => i + 1));
    expect(created.length).toBeGreaterThanOrEqual(28);
  });

  it("gives every event its own key, so live copies replace nothing and add nothing", () => {
    expect(new Set(events.map((e) => e!.key)).size).toBe(archive.events.length);
  });

  it("is ignored for any other deployment", () => {
    expect(fromArchive(archive, "CANOTHERCONTRACT")).toEqual([]);
  });
});
