import type { Category } from "@/db/schema";
import { spendingByCategory } from "@/lib/money";
import type { DayWrap, WrapEntry } from "@/lib/wrapped";

/** One day's income and expense entries as a DayWrap: totals, the top expense, categories, linked payments and a repeated What. */
export function dayWrap(date: string, entries: WrapEntry[], categories: Pick<Category, "id" | "name">[]): DayWrap {
  const day = entries.filter((e) => e.date === date && (e.type === "income" || e.type === "expense"));
  const expenses = day.filter((e) => e.type === "expense");
  const sum = (list: WrapEntry[]) => list.reduce((total, e) => total + e.amount, 0);
  const group = (e: WrapEntry) => (e.billId ? "Bills" : e.debtId ? "Debts" : e.installmentId ? "Installments" : "Uncategorized");

  let biggest: WrapEntry | null = null;
  for (const e of expenses) if (!biggest || e.amount > biggest.amount) biggest = e;
  const top = biggest && {
    name: biggest.payee?.trim() || categories.find((c) => c.id === biggest.categoryId)?.name || group(biggest),
    amount: biggest.amount,
  };

  const payments = (["Bill", "Debt", "Installment"] as const)
    .map((kind) => {
      const list = expenses.filter((e) => (kind === "Bill" ? e.billId : kind === "Debt" ? e.debtId : e.installmentId));
      return { kind, count: list.length, amount: sum(list) };
    })
    .filter((p) => p.count > 0);

  const whats = new Map<string, { name: string; count: number; amount: number }>();
  for (const e of expenses) {
    const name = e.payee?.trim();
    if (!name) continue;
    const seen = whats.get(name.toLowerCase()) ?? { name, count: 0, amount: 0 };
    seen.count++;
    seen.amount += e.amount;
    whats.set(name.toLowerCase(), seen);
  }
  let repeat: DayWrap["repeat"] = null;
  for (const w of whats.values()) {
    if (w.count >= 2 && (!repeat || w.count > repeat.count || (w.count === repeat.count && w.amount > repeat.amount))) repeat = w;
  }

  return {
    date,
    income: sum(day.filter((e) => e.type === "income")),
    spent: sum(expenses),
    entries: day.length,
    top,
    categories: spendingByCategory(`${date.slice(0, 7)}-01`, day, categories),
    payments,
    repeat,
  };
}
