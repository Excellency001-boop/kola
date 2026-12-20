import { describe, expect, it } from "vitest";
import { creditSummary, daysOverdue } from "./credit";
import type { Invoice } from "../contract/kola";
import { DAY } from "./time";

const BUYER = "GBUYER";
const T0 = 1_800_000_000;

function inv(id: number, over: Partial<Invoice>): Invoice {
  return {
    id,
    supplier: "GSUP",
    buyer: BUYER,
    faceValue: 1_000_0000000n,
    askBps: 9700,
    dueDate: T0,
    docHash: "",
    status: "Issued",
    funder: null,
    createdAt: T0 - 60 * DAY,
    confirmedAt: null,
    fundedAt: null,
    closedAt: null,
    ...over,
  };
}

describe("creditSummary", () => {
  it("times each payment against its due date", () => {
    const s = creditSummary(
      [
        inv(1, { status: "Repaid", confirmedAt: T0 - 50 * DAY, fundedAt: T0 - 49 * DAY, closedAt: T0 - 3 * DAY }),
        inv(2, { status: "Repaid", confirmedAt: T0 - 50 * DAY, fundedAt: T0 - 49 * DAY, closedAt: T0 }),
        inv(3, { status: "Repaid", confirmedAt: T0 - 50 * DAY, fundedAt: T0 - 49 * DAY, closedAt: T0 + 3600 }),
      ],
      BUYER,
      T0 + 10 * DAY,
    );
    expect(s.payments.map((p) => [p.id, p.days, p.state])).toEqual([
      [1, -3, "early"],
      [2, 0, "on-due"],
      // An hour after the due date counts as late, as it does in the contract.
      [3, 1, "late"],
    ]);
    expect(s.onTimeShare).toBeCloseTo(2 / 3);
    expect(s.medianDays).toBe(0);
  });

  it("counts an unpaid default as overdue and owed", () => {
    const s = creditSummary(
      [inv(4, { status: "Defaulted", confirmedAt: T0 - 50 * DAY, fundedAt: T0 - 49 * DAY, closedAt: T0 + 8 * DAY })],
      BUYER,
      T0 + 12 * DAY,
    );
    expect(s.payments[0]).toMatchObject({ state: "defaulted", paidAt: null, days: 12 });
    expect(s.outstanding).toBe(1_000_0000000n);
    expect(s.onTimeShare).toBe(0);
    expect(s.medianDays).toBeNull();
  });

  it("lists funded invoices as upcoming and ignores other buyers and unconfirmed invoices", () => {
    const s = creditSummary(
      [
        inv(5, { status: "Funded", confirmedAt: T0 - 5 * DAY, fundedAt: T0 - 4 * DAY, dueDate: T0 + 30 * DAY }),
        inv(6, { status: "Funded", confirmedAt: T0 - 5 * DAY, fundedAt: T0 - 4 * DAY, dueDate: T0 + 10 * DAY }),
        inv(7, { status: "Issued" }),
        inv(8, { status: "Repaid", buyer: "GOTHER", confirmedAt: T0, closedAt: T0 }),
      ],
      BUYER,
      T0,
    );
    expect(s.upcoming.map((i) => i.id)).toEqual([6, 5]);
    expect(s.overdue).toHaveLength(0);
    expect(s.nextDue).toBe(T0 + 10 * DAY);
    expect(s.payments).toHaveLength(0);
    expect(s.onTimeShare).toBeNull();
    expect(s.confirmedVolume).toBe(2_000_0000000n);
  });

  it("separates funded invoices that are past due from those still to come", () => {
    const s = creditSummary(
      [
        inv(9, { status: "Funded", confirmedAt: T0 - 40 * DAY, fundedAt: T0 - 39 * DAY, dueDate: T0 - 2 * DAY - 3600 }),
        inv(10, { status: "Funded", confirmedAt: T0 - 5 * DAY, fundedAt: T0 - 4 * DAY, dueDate: T0 + 20 * DAY }),
      ],
      BUYER,
      T0,
    );
    expect(s.overdue.map((i) => i.id)).toEqual([9]);
    expect(s.upcoming.map((i) => i.id)).toEqual([10]);
    expect(s.nextDue).toBe(T0 + 20 * DAY);
    // Both are still owed; an overdue invoice only becomes a default after the grace period.
    expect(s.outstanding).toBe(2_000_0000000n);
    expect(s.payments).toHaveLength(0);
    expect(daysOverdue(T0 - 2 * DAY - 3600, T0)).toBe(3);
    expect(daysOverdue(T0 + DAY, T0)).toBe(0);
  });
});
