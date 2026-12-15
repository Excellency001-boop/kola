import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount, UNIT } from "./money";

describe("amounts", () => {
  it("formats base units with separators and rounding", () => {
    expect(formatAmount(10_000n * UNIT)).toBe("10,000.00");
    expect(formatAmount(9_650n * UNIT + 5_000_000n)).toBe("9,650.50");
    expect(formatAmount(1n)).toBe("0.00");
    expect(formatAmount(49_999n)).toBe("0.00");
    expect(formatAmount(50_000n)).toBe("0.01");
    expect(formatAmount(-25n * UNIT)).toBe("-25.00");
    expect(formatAmount(1_234_567n * UNIT, { decimals: 0 })).toBe("1,234,567");
  });

  it("parses what people type", () => {
    expect(parseAmount("10,000")).toBe(10_000n * UNIT);
    expect(parseAmount("0.5")).toBe(5_000_000n);
    expect(parseAmount(" 1 200.25 ")).toBe(1_200n * UNIT + 2_500_000n);
    expect(parseAmount("1.12345678")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("round-trips", () => {
    for (const text of ["0.01", "9,700.00", "123,456.78"]) expect(formatAmount(parseAmount(text)!)).toBe(text);
  });
});
