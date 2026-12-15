/**
 * Token amounts are i128 base units (7 decimals) on-chain. They stay bigint
 * everywhere in the app and are only turned into text at the edge.
 */
export const DECIMALS = 7;
export const UNIT = 10n ** BigInt(DECIMALS);

/** "12,400.00" — two decimals, rounded half-up, with thousands separators. */
export function formatAmount(units: bigint, opts: { decimals?: number } = {}): string {
  const shown = opts.decimals ?? 2;
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const scale = 10n ** BigInt(DECIMALS - shown);
  const rounded = (abs + scale / 2n) / scale;
  const whole = rounded / 10n ** BigInt(shown);
  const frac = rounded % 10n ** BigInt(shown);
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fracText = shown > 0 ? "." + frac.toString().padStart(shown, "0") : "";
  return (negative ? "-" : "") + wholeText + fracText;
}

/** Parses user input like "12,400.5" into base units. Returns null if invalid. */
export function parseAmount(text: string): bigint | null {
  const clean = text.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{0,7})?$/.test(clean)) return null;
  const [whole = "0", frac = ""] = clean.split(".");
  return BigInt(whole) * UNIT + BigInt(frac.padEnd(DECIMALS, "0"));
}

export function bpsToPercent(bps: number, digits = 2): string {
  return (bps / 100).toFixed(digits) + "%";
}
