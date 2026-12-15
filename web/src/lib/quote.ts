/**
 * Mirrors the contract's pricing (`quote_amounts` in contracts/kola/src/lib.rs)
 * so the app can show exact numbers before anything is signed. The contract
 * remains the source of truth: funding returns its own quote.
 */
const BPS = 10_000n;
const SECONDS_PER_YEAR = 365 * 24 * 60 * 60;

export interface Quote {
  price: bigint;
  fee: bigint;
  supplierReceives: bigint;
  faceValue: bigint;
}

export function quote(faceValue: bigint, askBps: number, feeBps: number): Quote | null {
  const price = (faceValue * BigInt(askBps)) / BPS;
  const fee = (faceValue * BigInt(feeBps)) / BPS;
  const supplierReceives = price - fee;
  if (faceValue <= 0n || supplierReceives <= 0n) return null;
  return { price, fee, supplierReceives, faceValue };
}

/** Simple annualised return on the price paid, assuming repayment on the due date. */
export function annualYield(price: bigint, faceValue: bigint, secondsToDue: number): number | null {
  if (price <= 0n || secondsToDue <= 0) return null;
  const gain = Number(faceValue - price) / Number(price);
  return (gain * SECONDS_PER_YEAR) / secondsToDue;
}

/** What a supplier gives up for being paid now, annualised. */
export function annualCost(askBps: number, feeBps: number, secondsToDue: number): number | null {
  if (secondsToDue <= 0) return null;
  const received = (askBps - feeBps) / 10_000;
  if (received <= 0) return null;
  return ((1 - received) / received) * (SECONDS_PER_YEAR / secondsToDue);
}
