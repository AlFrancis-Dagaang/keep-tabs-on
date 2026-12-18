import type { Transaction } from "@/db/schema";
import type { InsightEntry } from "@/lib/money";

// The shape of a Wrapped edition. Computed when the page opens from income, expense and transfer entries; spent is money leaving net worth.
// Functions that return these (all pure, tested, amounts in centavos, dates "YYYY-MM-DD" on the Manila calendar):
//   dayWrap(date, entries, categories, outside)           in lib/wrapped-day.ts
//   monthWrap(month, entries, categories, limits, today, outside)  in lib/wrapped-month.ts  (month is "YYYY-MM-01")
// Copy for the page lives in lib/wrapped-copy.ts.

export type WrapEntry = InsightEntry & Pick<Transaction, "payee">;

export type WrapRow = { name: string; amount: number };
// A "What" (payee) seen more than once, with how many times and what it came to.
export type WrapRepeat = { name: string; count: number; amount: number };

export type DayWrap = {
  date: string;
  income: number;
  spent: number;
  entries: number; // income, expense and counted transfer entries that day
  top: WrapRow | null; // biggest single expense: its What, else its category, else Bills / Debts / Installments / Uncategorized
  categories: WrapRow[]; // biggest first, grouped as Insights groups them
  payments: { kind: "Bill" | "Debt" | "Installment"; count: number; amount: number }[]; // linked payments, only kinds that occurred
  repeat: WrapRepeat | null; // a What used twice or more that day
};

export type MonthWrap = {
  month: string;
  income: number;
  spent: number;
  left: number; // income - spent
  previousSpent: number;
  change: number | null; // % vs the month before; null when it had no spending
  days: number; // days counted: the whole month, or up to and including today for the current month
  perDay: number[]; // spent each day of the whole month, length = days in month, future days 0
  biggestDay: { date: string; amount: number } | null; // earliest date wins a tie
  biggestExpense: (WrapRow & { date: string }) | null;
  noSpendDays: number; // of `days`
  average: number; // spent / days, rounded
  categories: WrapRow[]; // all, biggest first (the page shows the top 3)
  repeat: WrapRepeat | null; // the most repeated What, seen 3 or more times
  budget: { limited: number; kept: number; worst: WrapRow | null } | null; // null when no category has a limit; worst = most over its limit, `amount` is how much
};
