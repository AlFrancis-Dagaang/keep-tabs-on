import { describe, expect, it } from "vitest";
import { dayWrap } from "./wrapped-day";
import type { WrapEntry } from "./wrapped";

const day = "2026-12-05";
const none = new Set<string>();
const cats = [
  { id: "food", name: "Food" },
  { id: "fun", name: "Fun" },
];
const e = (o: Partial<WrapEntry>): WrapEntry => ({ type: "expense", amount: 100, date: day, categoryId: null, billId: null, debtId: null, installmentId: null, accountId: "a", toAccountId: null, toName: null, setAsideBillId: null, setAsideDebtId: null, setAsideGoalId: null, setAsideInstallmentId: null, payee: null, received: false, ...o });

describe("dayWrap", () => {
  it("is all zeros for an empty day", () => {
    expect(dayWrap(day, [], cats, none)).toEqual({ date: day, income: 0, spent: 0, entries: 0, top: null, categories: [], payments: [], repeat: null });
  });

  it("leaves received money out of income but still counts the entry", () => {
    const w = dayWrap(day, [e({ type: "income", amount: 5000 }), e({ type: "income", amount: 700, received: true })], cats, none);
    expect(w).toMatchObject({ income: 5000, entries: 2 });
  });

  it("counts income only", () => {
    const w = dayWrap(day, [e({ type: "income", amount: 5000 })], cats, none);
    expect(w).toMatchObject({ income: 5000, spent: 0, entries: 1, top: null, categories: [] });
  });

  it("counts a grouped expense once, at its sum", () => {
    const w = dayWrap(day, [e({ amount: 900, categoryId: "food", payee: "Mall" })], cats, none);
    expect(w).toMatchObject({ spent: 900, entries: 1, top: { name: "Mall", amount: 900 }, categories: [{ name: "Food", amount: 900 }] });
  });

  it("ignores transfers and other dates", () => {
    const w = dayWrap(day, [e({ type: "transfer", amount: 700 }), e({ amount: 300, date: "2026-12-04" }), e({ amount: 50 })], cats, none);
    expect(w).toMatchObject({ spent: 50, entries: 1 });
  });

  it("counts a transfer to someone and skips a payment from an outside account, which still shows as paid", () => {
    const outside = new Set(["jar"]);
    const w = dayWrap(day, [e({ type: "transfer", amount: 700, toName: "Mom" }), e({ amount: 2000, billId: "b1", accountId: "jar" })], cats, outside);
    expect(w).toMatchObject({ spent: 700, entries: 2, top: { name: "Transfers out", amount: 700 } });
    expect(w.categories).toEqual([{ name: "Transfers out", amount: 700 }]);
    expect(w.payments).toEqual([{ kind: "Bill", count: 1, amount: 2000 }]);
  });

  it("groups a bill payment as Bills and lists it in payments", () => {
    const w = dayWrap(day, [e({ amount: 2000, billId: "b1" }), e({ amount: 500, billId: "b2" }), e({ amount: 100, debtId: "d1" })], cats, none);
    expect(w.categories).toEqual([
      { name: "Bills", amount: 2500 },
      { name: "Debts", amount: 100 },
    ]);
    expect(w.payments).toEqual([
      { kind: "Bill", count: 2, amount: 2500 },
      { kind: "Debt", count: 1, amount: 100 },
    ]);
    expect(w.top?.name).toBe("Bills");
  });

  it("names the top expense by What, category, then Uncategorized; the first wins a tie", () => {
    expect(dayWrap(day, [e({ amount: 10, payee: "A" }), e({ amount: 10, payee: "B" })], cats, none).top).toEqual({ name: "A", amount: 10 });
    expect(dayWrap(day, [e({ amount: 10, categoryId: "fun", payee: "  " })], cats, none).top?.name).toBe("Fun");
    expect(dayWrap(day, [e({ amount: 10 })], cats, none).top?.name).toBe("Uncategorized");
  });

  it("finds a repeated What case-insensitively, keeping the first spelling", () => {
    const w = dayWrap(day, [e({ payee: "Kape" }), e({ payee: " kape " }), e({ payee: "Taxi", amount: 50 }), e({ payee: "Taxi", amount: 50 }), e({ payee: "KAPE", amount: 1 })], cats, none);
    expect(w.repeat).toEqual({ name: "Kape", count: 3, amount: 201 });
  });

  it("has no repeat when each What is used once", () => {
    expect(dayWrap(day, [e({ payee: "A" }), e({ payee: "B" }), e({})], cats, none).repeat).toBeNull();
  });
});
