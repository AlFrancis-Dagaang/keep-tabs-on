import type { Category } from "@/db/schema";
import { spendingByCategory, spendName, spentAmount } from "@/lib/money";
import type { DayWrap, WrapEntry } from "@/lib/wrapped";

/** One day as a DayWrap: income, spent (money leaving net worth), the top spend, categories, linked payments and a repeated What. */
export function dayWrap(date: string, entries: WrapEntry[], categories: Pick<Category, "id" | "name">[], outside: Set<string>): DayWrap {
  const onDay = entries.filter((e) => e.date === date);
  const counted = onDay.filter((e) => spentAmount(e, outside) > 0);
  const incomes = onDay.filter((e) => e.type === "income");
  // A payment from an outside account is not spent again, but it still shows as paid.
  const expenses = onDay.filter((e) => e.type === "expense");
  const sum = (list: WrapEntry[]) => list.reduce((total, e) => total + e.amount, 0);

  let biggest: WrapEntry | null = null;
  for (const e of counted) if (!biggest || e.amount > biggest.amount) biggest = e;
  const top = biggest && { name: biggest.payee?.trim() || spendName(biggest, categories), amount: biggest.amount };

  const payments = (["Bill", "Debt", "Installment"] as const)
    .map((kind) => {
      const list = expenses.filter((e) => (kind === "Bill" ? e.billId : kind === "Debt" ? e.debtId : e.installmentId));
      return { kind, count: list.length, amount: sum(list) };
    })
    .filter((p) => p.count > 0);

  const whats = new Map<string, { name: string; count: number; amount: number }>();
  for (const e of counted) {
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
    income: sum(incomes.filter((e) => !e.received)),
    spent: sum(counted),
    entries: new Set([...incomes, ...expenses, ...counted]).size,
    top,
    categories: spendingByCategory(`${date.slice(0, 7)}-01`, counted, categories, outside),
    payments,
    repeat,
  };
}
