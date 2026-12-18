import { describe, expect, it } from "vitest";
import type { BudgetLimit } from "./money";
import { monthWrap } from "./wrapped-month";
import type { WrapEntry } from "./wrapped";

const month = "2026-11-01";
const none = new Set<string>();
const categories = [
  { id: "food", name: "Food", kind: "spending" as const },
  { id: "fun", name: "Fun", kind: "spending" as const },
  { id: "pay", name: "Salary", kind: "income" as const },
];
const entry = (date: string, amount: number, extra: Partial<WrapEntry> = {}): WrapEntry =>
  ({ type: "expense", amount, date, categoryId: null, billId: null, debtId: null, installmentId: null, accountId: "a", toAccountId: null, toName: null, setAsideBillId: null, setAsideDebtId: null, setAsideGoalId: null, setAsideInstallmentId: null, payee: null, received: false, ...extra });
const wrap = (entries: WrapEntry[], today = "2026-12-05", limits: BudgetLimit[] = []) => monthWrap(month, entries, categories, limits, today, none);

describe("monthWrap", () => {
  it("is all zeros and nulls for a month with no entries", () => {
    const w = wrap([]);
    expect(w).toMatchObject({ income: 0, spent: 0, left: 0, previousSpent: 0, change: null, days: 30, noSpendDays: 30, average: 0, biggestDay: null, biggestExpense: null, repeat: null, budget: null, categories: [] });
    expect(w.perDay).toEqual(Array(30).fill(0));
  });

  it("counts days up to and including today in the current month, and 0 for a future month", () => {
    const entries = [entry("2026-11-01", 100), entry("2026-11-03", 200), entry("2026-11-20", 999)];
    const w = wrap(entries, "2026-11-04");
    expect(w.days).toBe(4);
    expect(w.noSpendDays).toBe(2);
    expect(w.average).toBe(Math.round(1299 / 4));
    expect(w.perDay).toHaveLength(30);
    expect(wrap([], "2026-10-31")).toMatchObject({ days: 0, average: 0, noSpendDays: 0 });
  });

  it("counts the whole month once it is past", () => {
    expect(wrap([entry("2026-11-30", 300)]).days).toBe(30);
    expect(monthWrap("2026-02-01", [], categories, [], "2026-12-05", none).perDay).toHaveLength(28);
  });

  it("picks the earliest day and expense on a tie", () => {
    const w = wrap([entry("2026-11-09", 500), entry("2026-11-02", 300), entry("2026-11-02", 200), entry("2026-11-12", 500, { payee: " Jollibee " })]);
    expect(w.biggestDay).toEqual({ date: "2026-11-02", amount: 500 });
    expect(w.biggestExpense).toEqual({ name: "Uncategorized", amount: 500, date: "2026-11-09" });
  });

  it("names the biggest expense by payee, then category, then linked kind", () => {
    expect(wrap([entry("2026-11-02", 500, { payee: "Jollibee", categoryId: "food" })]).biggestExpense?.name).toBe("Jollibee");
    expect(wrap([entry("2026-11-02", 500, { categoryId: "food" })]).biggestExpense?.name).toBe("Food");
    expect(wrap([entry("2026-11-02", 500, { debtId: "d" })]).biggestExpense?.name).toBe("Debts");
  });

  it("has no repeat below 3 and finds one at 3 despite case", () => {
    expect(wrap([entry("2026-11-01", 10, { payee: "Grab" }), entry("2026-11-02", 10, { payee: "grab" })]).repeat).toBeNull();
    const w = wrap([entry("2026-11-01", 10, { payee: "Grab" }), entry("2026-11-02", 20, { payee: "grab" }), entry("2026-11-03", 30, { payee: "GRAB " }), entry("2026-11-04", 5, { payee: "  " })]);
    expect(w.repeat).toEqual({ name: "Grab", count: 3, amount: 60 });
  });

  it("counts kept and over budgets and names the worst", () => {
    const limits: BudgetLimit[] = [{ categoryId: "food", month, budget: 1000 }, { categoryId: "fun", month, budget: 500 }];
    const w = wrap([entry("2026-11-02", 1500, { categoryId: "food" }), entry("2026-11-03", 500, { categoryId: "fun" })], "2026-12-05", limits);
    expect(w.budget).toEqual({ limited: 2, kept: 1, worst: { name: "Food", amount: 500 } });
    const kept = wrap([entry("2026-11-02", 100, { categoryId: "food" })], "2026-12-05", limits);
    expect(kept.budget).toEqual({ limited: 2, kept: 2, worst: null });
  });

  it("counts a set-aside to an outside account and skips a payment from it", () => {
    const outside = new Set(["jar"]);
    const w = monthWrap(month, [
      entry("2026-11-02", 1000, { type: "transfer", toAccountId: "jar", setAsideBillId: "b1" }),
      entry("2026-11-20", 1000, { billId: "b1", accountId: "jar" }),
    ], categories, [], "2026-12-05", outside);
    expect(w).toMatchObject({ spent: 1000, categories: [{ name: "Bills", amount: 1000 }], biggestDay: { date: "2026-11-02", amount: 1000 } });
  });

  it("ignores transfers and counts a grouped expense (one row) once", () => {
    const w = wrap([entry("2026-11-02", 9999, { type: "transfer" }), entry("2026-11-03", 700, { categoryId: "food" }), entry("2026-11-05", 1000, { type: "income" })]);
    expect(w).toMatchObject({ spent: 700, income: 1000, left: 300, biggestDay: { date: "2026-11-03", amount: 700 } });
    expect(w.categories).toEqual([{ name: "Food", amount: 700 }]);
  });

  it("gives a change against last month, null when it had none", () => {
    const w = wrap([entry("2026-10-10", 1000), entry("2026-11-10", 1500)]);
    expect(w).toMatchObject({ previousSpent: 1000, change: 50 });
    expect(wrap([entry("2026-11-10", 1500)]).change).toBeNull();
  });
});
