import { describe, expect, it } from "vitest";
import { annualCost, annualYield, quote } from "./quote";
import { UNIT } from "./money";

const DAY = 86_400;

describe("quote mirrors the contract", () => {
  it("matches the worked example in the README", () => {
    // $10,000 face at a 97% ask with a 0.5% fee: funder pays 9,700, supplier gets 9,650.
    expect(quote(10_000n * UNIT, 9_700, 50)).toEqual({
      price: 9_700n * UNIT,
      fee: 50n * UNIT,
      supplierReceives: 9_650n * UNIT,
      faceValue: 10_000n * UNIT,
    });
  });

  it("rounds down like the contract's integer division", () => {
    const q = quote(333n, 9_700, 50)!;
    expect(q.price).toBe(323n);
    expect(q.fee).toBe(1n);
  });

  it("refuses quotes that leave the supplier nothing", () => {
    expect(quote(0n, 9_700, 50)).toBeNull();
    expect(quote(1n, 5_000, 50)).toBeNull();
  });
});

describe("annualised rates", () => {
  it("prices a 60-day 97% invoice at about 19% a year for the funder", () => {
    const y = annualYield(9_700n * UNIT, 10_000n * UNIT, 60 * DAY)!;
    expect(y).toBeCloseTo(0.1881, 3);
  });

  it("gives the supplier's cost including the fee", () => {
    expect(annualCost(9_700, 50, 60 * DAY)!).toBeCloseTo(0.2206, 3);
  });

  it("has no rate once the due date has passed", () => {
    expect(annualYield(1n, 2n, 0)).toBeNull();
    expect(annualCost(9_700, 50, -1)).toBeNull();
  });
});
