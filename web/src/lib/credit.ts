/**
 * A buyer's payment behaviour, derived from its invoices on the contract.
 * The contract's BuyerRecord holds the counts; this adds the timing of each
 * payment, which the record doesn't keep but each invoice does.
 */
import type { Invoice } from "../contract/kola";
import { DAY } from "./time";

export type PaymentState = "early" | "on-due" | "late" | "defaulted";

export interface Payment {
  id: number;
  faceValue: bigint;
  dueDate: number;
  /** When the buyer paid; null while a default is unpaid. */
  paidAt: number | null;
  /** Days after the due date it was paid (negative = early). For an unpaid default, days overdue so far. */
  days: number;
  state: PaymentState;
}

export interface CreditSummary {
  payments: Payment[];
  /** Funded invoices not yet due: what the buyer owes funders next. */
  upcoming: Invoice[];
  /** Funded invoices past their due date and still unpaid, oldest first. Not yet a default on the record: that waits for the grace period. */
  overdue: Invoice[];
  outstanding: bigint;
  nextDue: number | null;
  /** Share of settled payments made by the due date, 0–1; null with no history. */
  onTimeShare: number | null;
  /** Median days relative to the due date across paid invoices (negative = early). */
  medianDays: number | null;
  confirmedVolume: bigint;
}

/** Same rule as the contract: on time means paid at or before the due date. */
function stateOf(days: number, paid: boolean): PaymentState {
  if (!paid) return "defaulted";
  if (days > 0) return "late";
  return days < 0 ? "early" : "on-due";
}

/** Whole days from the due date. Late rounds up (an hour late is 1 day late); early rounds toward the due date. */
const wholeDays = (seconds: number) => (seconds > 0 ? Math.ceil(seconds / DAY - 1e-9) : seconds < 0 ? -Math.floor(-seconds / DAY) : 0);

/** Whole days an invoice is past its due date, counted as the contract would: a partial day is a day. */
export const daysOverdue = (dueDate: number, now: number) => Math.max(0, wholeDays(now - dueDate));

export function creditSummary(invoices: Invoice[], buyer: string, now: number): CreditSummary {
  const mine = invoices.filter((i) => i.buyer === buyer);
  const payments: Payment[] = [];
  for (const i of mine) {
    if (i.status === "Repaid" && i.closedAt != null) {
      const late = i.closedAt > i.dueDate;
      const days = wholeDays(i.closedAt - i.dueDate);
      payments.push({ id: i.id, faceValue: i.faceValue, dueDate: i.dueDate, paidAt: i.closedAt, days, state: late ? "late" : stateOf(days, true) });
    } else if (i.status === "Defaulted") {
      payments.push({ id: i.id, faceValue: i.faceValue, dueDate: i.dueDate, paidAt: null, days: wholeDays(now - i.dueDate), state: "defaulted" });
    }
  }
  payments.sort((a, b) => a.dueDate - b.dueDate || a.id - b.id);

  const funded = mine.filter((i) => i.status === "Funded").sort((a, b) => a.dueDate - b.dueDate);
  const upcoming = funded.filter((i) => i.dueDate >= now);
  const overdue = funded.filter((i) => i.dueDate < now);
  const owed = mine.filter((i) => i.status === "Funded" || i.status === "Defaulted");
  const paid = payments.filter((p) => p.paidAt != null);
  const settled = payments.length;
  const onTime = payments.filter((p) => p.state === "early" || p.state === "on-due").length;
  const sorted = paid.map((p) => p.days).sort((a, b) => a - b);
  const mid = sorted.length >> 1;

  return {
    payments,
    upcoming,
    overdue,
    outstanding: owed.reduce((s, i) => s + i.faceValue, 0n),
    nextDue: upcoming[0]?.dueDate ?? null,
    onTimeShare: settled ? onTime / settled : null,
    medianDays: sorted.length ? (sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)) : null,
    confirmedVolume: mine.filter((i) => i.confirmedAt != null).reduce((s, i) => s + i.faceValue, 0n),
  };
}
