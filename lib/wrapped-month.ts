import type { Category } from "@/db/schema";
import { type BudgetLimit, budgetFor, monthChange, monthTotals, previousMonth, spendingByCategory, spendName, spentAmount } from "./money";
import type { MonthWrap, WrapEntry } from "./wrapped";

/** A month's Wrapped: totals, the day and expense that stood out, the most repeated What and how the budget held. Spent is money leaving net worth, so a transfer out counts. */
export function monthWrap(month: string, entries: WrapEntry[], categories: Pick<Category, "id" | "name" | "kind">[], limits: BudgetLimit[], today: string, outside: Set<string>): MonthWrap {
  const prefix = month.slice(0, 8);
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const { income, spent } = monthTotals(month, entries, outside);
  const previousSpent = monthTotals(previousMonth(month), entries, outside).spent;
  const days = today.slice(0, 7) === month.slice(0, 7) ? Number(today.slice(8, 10)) : today < month ? 0 : length;

  const expenses = entries.filter((e) => spentAmount(e, outside) > 0 && e.date.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date));
  const perDay = Array.from({ length }, () => 0);
  for (const e of expenses) perDay[Number(e.date.slice(8, 10)) - 1] += e.amount;

  let biggest = -1;
  perDay.forEach((amount, i) => { if (amount > 0 && (biggest < 0 || amount > perDay[biggest])) biggest = i; });

  // Sorted by date above, so a strict > keeps the earliest on a tie.
  const top = expenses.reduce<WrapEntry | null>((best, e) => (!best || e.amount > best.amount ? e : best), null);

  const payees = new Map<string, { name: string; count: number; amount: number }>();
  for (const e of expenses) {
    const name = e.payee?.trim();
    if (!name) continue;
    const seen = payees.get(name.toLowerCase()) ?? { name, count: 0, amount: 0 };
    seen.count += 1;
    seen.amount += e.amount;
    payees.set(name.toLowerCase(), seen);
  }
  const repeat = [...payees.values()].filter((p) => p.count >= 3).sort((a, b) => b.count - a.count || b.amount - a.amount)[0] ?? null;

  const limited = budgetFor(month, categories, limits, entries).rows.filter((row) => row.budget !== null);
  const worst = limited.filter((row) => row.spent > row.budget!).sort((a, b) => (b.spent - b.budget!) - (a.spent - a.budget!))[0];

  return {
    month,
    income,
    spent,
    left: income - spent,
    previousSpent,
    change: monthChange(spent, previousSpent),
    days,
    perDay,
    biggestDay: biggest < 0 ? null : { date: `${prefix}${String(biggest + 1).padStart(2, "0")}`, amount: perDay[biggest] },
    biggestExpense: top && { name: top.payee?.trim() || spendName(top, categories), amount: top.amount, date: top.date },
    noSpendDays: perDay.slice(0, days).filter((amount) => amount === 0).length,
    average: days === 0 ? 0 : Math.round(spent / days),
    categories: spendingByCategory(month, entries, categories, outside),
    repeat,
    budget: limited.length === 0 ? null : {
      limited: limited.length,
      kept: limited.filter((row) => row.spent <= row.budget!).length,
      worst: worst ? { name: worst.name, amount: worst.spent - worst.budget! } : null,
    },
  };
}
