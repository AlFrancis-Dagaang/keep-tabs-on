import { describe, expect, it } from "vitest";
import { budgetCopy, dayCopy, monthCopy } from "./wrapped-copy";
import type { DayWrap, MonthWrap } from "./wrapped";

const money = (c: number) => `₱${(c / 100).toLocaleString("en-US")}`;
const day: DayWrap = { date: "2026-11-22", income: 0, spent: 128400, entries: 6, top: { name: "Groceries", amount: 74000 }, categories: [{ name: "Food", amount: 94000 }], payments: [], repeat: null };
const month: MonthWrap = {
  month: "2026-11-01", income: 3850000, spent: 2431000, left: 1419000, previousSpent: 2642000, change: -8, days: 30, perDay: [], biggestDay: null,
  biggestExpense: { name: "Rent", amount: 800000, date: "2026-11-01" }, noSpendDays: 6, average: 81000, categories: [{ name: "Housing", amount: 800000 }], repeat: null, budget: null,
};

describe("dayCopy", () => {
  it("writes the headline, deck and a category quote", () => {
    expect(dayCopy(day, money)).toEqual({
      headline: "Spent ₱1,284. Food stole the show.",
      deck: "Nothing came in, ₱1,284 went out. The biggest single expense was Groceries, ₱740, 58% of the day.",
      quote: "Food led the day.",
    });
  });
  it("mentions income when some came in", () => {
    expect(dayCopy({ ...day, income: 50000 }, money).deck).toMatch(/^₱500 came in, ₱1,284 went out\./);
  });
  it("quotes the repeat first", () => {
    expect(dayCopy({ ...day, repeat: { name: "Coffee", count: 2, amount: 20000 } }, money).quote).toBe("Coffee, 2 times. ₱200.");
  });
  it("is quiet when nothing was spent or earned", () => {
    expect(dayCopy({ ...day, spent: 0, entries: 0, top: null, categories: [] }, money)).toEqual({ headline: "A quiet day.", deck: "Nothing spent.", quote: "Nothing stood out." });
  });
  it("handles a day of income only", () => {
    expect(dayCopy({ ...day, spent: 0, income: 50000, top: null, categories: [] }, money).headline).toBe("Nothing spent.");
  });
  it("skips the category sentence when spending has no category rows", () => {
    expect(dayCopy({ ...day, categories: [] }, money).headline).toBe("Spent ₱1,284.");
  });
});

describe("monthCopy", () => {
  it("writes a saved month with the comparison", () => {
    expect(monthCopy(month, money, "November", "October")).toEqual({
      headline: "November: ₱24,310 gone, ₱14,190 saved.",
      deck: "Spending fell 8% from October. Rent was the biggest expense. 6 days cost nothing.",
      quote: "Housing led the month.",
    });
  });
  it("says overspent when left is negative", () => {
    expect(monthCopy({ ...month, left: -50000 }, money, "November", "October").headline).toBe("November: ₱24,310 gone, ₱500 overspent.");
  });
  it("leaves out the saved part with no income", () => {
    expect(monthCopy({ ...month, income: 0, left: -2431000 }, money, "November", "October").headline).toBe("November: ₱24,310 gone.");
  });
  it("omits the comparison when change is null, and says rose or level otherwise", () => {
    expect(monthCopy({ ...month, change: null }, money, "November", "October").deck).not.toContain("October");
    expect(monthCopy({ ...month, change: 12 }, money, "November", "October").deck).toMatch(/^Spending rose 12% from October\./);
    expect(monthCopy({ ...month, change: 0 }, money, "November", "October").deck).toMatch(/^Spending held level with October\./);
  });
  it("uses the singular for one no-spend day", () => {
    expect(monthCopy({ ...month, noSpendDays: 1 }, money, "November", "October").deck).toContain("1 day cost nothing.");
  });
  it("quotes the repeat", () => {
    expect(monthCopy({ ...month, repeat: { name: "Coffee", count: 14, amount: 217000 } }, money, "November", "October").quote).toBe("Coffee, 14 times. ₱2,170.");
  });
  it("handles a month with no spending", () => {
    expect(monthCopy({ ...month, spent: 0, left: 3850000, categories: [], biggestExpense: null }, money, "November", "October")).toEqual({
      headline: "November: nothing spent.", deck: "₱38,500 came in and nothing went out.", quote: "Nothing stood out.",
    });
  });
});

describe("budgetCopy", () => {
  it("is null with no limits", () => expect(budgetCopy(null, money)).toBeNull());
  it("names the worst category", () => {
    expect(budgetCopy({ limited: 5, kept: 4, worst: { name: "Food", amount: 42000 } }, money)).toBe("4 of 5 limits kept. Food went ₱420 over its limit.");
  });
  it("says all kept", () => expect(budgetCopy({ limited: 1, kept: 1, worst: null }, money)).toBe("Your limit was kept."));
});
