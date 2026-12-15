/**
 * Contract error codes (contracts/kola/src/errors.rs) in plain language.
 * The codes are stable, so the app maps on them rather than on messages.
 */
export const contractErrors: Record<number, string> = {
  1: "The fee is above the 5% cap.",
  2: "Kola is paused. Repayments, rejections and cancellations still work.",
  10: "The amount must be above zero.",
  11: "The advance must be between 50% and 100% of face value.",
  12: "The due date has to be in the future.",
  13: "Supplier and buyer can't be the same account.",
  14: "This document is already backing another invoice on Kola.",
  15: "That amount is too large.",
  16: "That buyer isn't verified on Kola, so it can't be invoiced.",
  17: "Company details are missing or too long.",
  20: "No invoice with that number.",
  21: "The invoice isn't in the right state for that.",
  22: "The invoice has passed its due date.",
  23: "The grace period after the due date hasn't ended yet.",
  24: "That address has never been registered as a buyer.",
};

export class KolaError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "KolaError";
  }
}

/** Turns anything thrown by the SDK, the wallet or the RPC into a KolaError. */
export function toKolaError(err: unknown): KolaError {
  if (err instanceof KolaError) return err;
  const text = err instanceof Error ? err.message : typeof err === "string" ? err : JSON.stringify(err);
  const match = /Error\(Contract, #(\d+)\)/.exec(text);
  if (match) {
    const code = Number(match[1]);
    return new KolaError(contractErrors[code] ?? `Contract error #${code}.`, code);
  }
  if (/user declined|rejected by the user|cancel/i.test(text)) return new KolaError("You declined the signature in your wallet.");
  if (/trustline|op_no_trust/i.test(text)) return new KolaError("This account has no KUSD trustline yet.");
  if (/underfunded|balance is not sufficient|insufficient/i.test(text)) return new KolaError("Not enough KUSD in this account.");
  return new KolaError(text.length > 240 ? text.slice(0, 240) + "…" : text);
}
