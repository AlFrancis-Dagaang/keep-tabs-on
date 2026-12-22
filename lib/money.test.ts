import { describe, expect, it } from "vitest";
import { type InsightEntry, accountHistory, balanceOf, balancesAfterEdit, billsDueSoon, billStatus, type BudgetExpense, budgetFor, budgetHistory, currencySymbol, debtLeft, type Entry, findLookAlike, formatDate, formatMoney, formatTime, installmentDueAfterRemove, isLinked, likePattern, manilaMonth, maxPaymentAmount, monthChange, monthlyTrend, monthRange, monthTotals, netWorth, netWorthCheck, nextDueDate, outsideNetWorth, parseItems, parseMoney, parseRange, periodTotals, previousDueDate, previousMonth, progressBlocks, setAsideOf, spendName, spendingByCategory, spentAmount, startingForBalance, toInput, weekRange, weekTotals } from "./money";

describe("parseMoney", () => {
  it("reads pesos into integer centavos", () => {
    expect(parseMoney("1,234.56")).toBe(123456);
    expect(parseMoney(" 50 ")).toBe(5000);
    expect(parseMoney("0.5")).toBe(50);
    expect(parseMoney("0")).toBe(0);
  });

  it("rejects negatives, extra decimals and junk", () => {
    for (const bad of ["-50", "1.234", "", "abc", "1.2.3", "₱100"]) expect(parseMoney(bad)).toBeNull();
  });
});

describe("formatMoney", () => {
  it("shows centavos in the chosen currency", () => {
    expect(formatMoney(123456, "PHP")).toBe("₱1,234.56");
    expect(formatMoney(123456, "USD")).toBe("$1,234.56");
    expect(toInput(123456)).toBe("1234.56");
  });

  it("gives the symbol for form labels", () => {
    expect(currencySymbol("PHP")).toBe("₱");
    expect(currencySymbol("USD")).toBe("$");
  });
});

const a = "a";
const b = "b";
const entries: Entry[] = [
  { type: "income", amount: 50000, accountId: a, toAccountId: null },
  { type: "expense", amount: 20000, accountId: a, toAccountId: null },
  { type: "transfer", amount: 30000, accountId: a, toAccountId: b },
  { type: "transfer", amount: 5000, accountId: b, toAccountId: a },
  { type: "expense", amount: 1000, accountId: b, toAccountId: null },
];

describe("balanceOf", () => {
  it("is starting + income − expenses + transfers in − transfers out", () => {
    expect(balanceOf({ id: a, startingBalance: 100000 }, entries)).toBe(100000 + 50000 - 20000 + 5000 - 30000);
    expect(balanceOf({ id: b, startingBalance: 0 }, entries)).toBe(30000 - 5000 - 1000);
  });

  it("ignores other accounts' entries", () => {
    expect(balanceOf({ id: "c", startingBalance: 700 }, entries)).toBe(700);
  });

  it("takes a transfer to someone outside the accounts out of the payer and credits nobody", () => {
    const outside: Entry = { type: "transfer", amount: 30000, accountId: a, toAccountId: null };
    expect(balanceOf({ id: a, startingBalance: 100000 }, [outside])).toBe(70000);
    expect(balanceOf({ id: b, startingBalance: 0 }, [outside])).toBe(0);
    expect(netWorth([a, b].map((id) => ({ balance: balanceOf({ id, startingBalance: 100000 }, [outside]), includeInNetWorth: true })))).toBe(170000);
  });
});

describe("netWorth", () => {
  const rows = [
    { balance: 100000, includeInNetWorth: true },
    { balance: 15000, includeInNetWorth: true },
    { balance: 500000, includeInNetWorth: false },
  ];

  it("sums every account when all are included", () => {
    expect(netWorth(rows.map((row) => ({ ...row, includeInNetWorth: true })))).toBe(615000);
  });

  it("leaves out excluded accounts", () => {
    expect(netWorth(rows)).toBe(115000);
  });

  it("is 0 with nothing included or no accounts", () => {
    expect(netWorth(rows.map((row) => ({ ...row, includeInNetWorth: false })))).toBe(0);
    expect(netWorth([])).toBe(0);
  });
});

describe("startingForBalance", () => {
  it("sets the starting balance so the shown balance equals the target", () => {
    const account = { id: a, startingBalance: 100000 };
    const startingBalance = startingForBalance(account, entries, 25050);
    expect(balanceOf({ id: a, startingBalance }, entries)).toBe(25050);
  });

  it("goes below zero when entries already exceed the target", () => {
    const account = { id: a, startingBalance: 0 };
    const income: Entry[] = [{ type: "income", amount: 50000, accountId: a, toAccountId: null }];
    expect(startingForBalance(account, income, 10000)).toBe(-40000);
  });
});

describe("nextDueDate", () => {
  it("adds 7 or 14 days for weekly and biweekly, across months and years", () => {
    expect(nextDueDate("2026-11-11", "weekly", 11)).toBe("2026-11-18");
    expect(nextDueDate("2026-12-31", "weekly", 31)).toBe("2027-01-07");
    expect(nextDueDate("2026-11-25", "biweekly", 25)).toBe("2026-12-09");
  });

  it("adds a month, three months or a year for the other repeats", () => {
    expect(nextDueDate("2026-11-15", "monthly", 15)).toBe("2026-12-15");
    expect(nextDueDate("2026-12-15", "monthly", 15)).toBe("2027-01-15");
    expect(nextDueDate("2026-11-15", "quarterly", 15)).toBe("2027-02-15");
    expect(nextDueDate("2026-11-15", "yearly", 15)).toBe("2027-11-15");
  });

  it("clamps to the month's last day, then returns to the due day", () => {
    expect(nextDueDate("2027-01-31", "monthly", 31)).toBe("2027-02-28");
    expect(nextDueDate("2028-01-31", "monthly", 31)).toBe("2028-02-29");
    expect(nextDueDate("2027-02-28", "monthly", 31)).toBe("2027-03-31");
    expect(nextDueDate("2026-11-30", "quarterly", 30)).toBe("2027-02-28");
    expect(nextDueDate("2028-02-29", "yearly", 29)).toBe("2029-02-28");
  });
});

describe("previousDueDate", () => {
  it("undoes nextDueDate for every repeat, across a year end and a February clamp", () => {
    for (const [date, repeat, day] of [
      ["2026-11-11", "weekly", 11], ["2026-12-31", "weekly", 31], ["2026-11-25", "biweekly", 25], ["2026-11-15", "monthly", 15],
      ["2026-12-15", "monthly", 15], ["2027-01-31", "monthly", 31], ["2027-02-28", "monthly", 31], ["2026-11-30", "quarterly", 30], ["2028-02-29", "yearly", 29],
    ] as const) {
      expect(previousDueDate(nextDueDate(date, repeat, day), repeat, day)).toBe(date);
    }
  });

  it("returns to the due day after a clamped month", () => {
    expect(previousDueDate("2027-03-31", "monthly", 31)).toBe("2027-02-28");
    expect(previousDueDate("2027-01-15", "monthly", 15)).toBe("2026-12-15");
  });
});

describe("installmentDueAfterRemove", () => {
  it("steps back a month, but not when the final payment is removed", () => {
    expect(installmentDueAfterRemove("2026-12-15", 15, 3, 12)).toBe("2026-11-15");
    expect(installmentDueAfterRemove("2026-12-15", 15, 12, 12)).toBe("2026-12-15");
  });
});

describe("maxPaymentAmount", () => {
  it("leaves room for the other payments, and a bill's payment keeps its cycle open", () => {
    expect(maxPaymentAmount(100000, 40000)).toBe(60000);
    expect(maxPaymentAmount(100000, 40000, true)).toBe(59999);
  });
});

describe("progressBlocks", () => {
  it("fills a block only once it's earned, and all 12 only when fully paid", () => {
    expect(progressBlocks(0, 120000)).toBe(0);
    expect(progressBlocks(30000, 120000)).toBe(3);
    expect(progressBlocks(119999, 120000)).toBe(11);
    expect(progressBlocks(120000, 120000)).toBe(12);
  });

  it("counts months for an installment: 2 of 6 paid fills 4 blocks, 6 of 6 fills all 12", () => {
    expect(progressBlocks(2, 6)).toBe(4);
    expect(progressBlocks(5, 6)).toBe(10);
    expect(progressBlocks(6, 6)).toBe(12);
  });
});

describe("manilaMonth", () => {
  it("turns the month at Manila midnight, 8 hours ahead of UTC", () => {
    expect(manilaMonth(new Date("2026-11-30T15:59:59Z"))).toBe("2026-11-01");
    expect(manilaMonth(new Date("2026-11-30T16:00:00Z"))).toBe("2026-12-01");
    expect(manilaMonth(new Date("2026-12-31T16:00:00Z"))).toBe("2027-01-01");
  });
});

describe("budget", () => {
  const categories = [
    { id: "food", name: "Food", kind: "spending" as const },
    { id: "fun", name: "Fun", kind: "spending" as const },
    { id: "salary", name: "Salary", kind: "income" as const },
  ];
  const expense = (amount: number, date: string, categoryId: string | null, more: Partial<BudgetExpense> = {}): BudgetExpense =>
    ({ type: "expense", amount, date, categoryId, billId: null, debtId: null, ...more });

  it("counts expenses in spending categories only, inside the month, without bill or debt payments", () => {
    const result = budgetFor("2026-11-01", categories, [{ categoryId: "food", month: "2026-11-01", budget: 1000 }], [
      expense(100, "2026-11-01", "food"),
      expense(200, "2026-11-30", "food"),
      expense(400, "2026-12-01", "food"), // next month
      expense(800, "2026-10-31", "food"), // last month
      expense(50, "2026-11-10", "food", { billId: "bill" }),
      expense(60, "2026-11-10", "food", { debtId: "debt" }),
      expense(70, "2026-11-10", "salary"),
      { ...expense(90, "2026-11-10", "food"), type: "income" },
      { ...expense(90, "2026-11-10", "food"), type: "transfer" },
      expense(30, "2026-11-10", "fun"),
    ]);
    expect(result.rows).toEqual([
      { id: "food", name: "Food", budget: 1000, spent: 300, left: 700 },
      { id: "fun", name: "Fun", budget: null, spent: 30, left: null },
    ]);
    // Fun has no limit, so it stays out of the totals.
    expect(result).toMatchObject({ budget: 1000, spent: 300, left: 700 });
  });

  it("uses the limit as it was in each month, so changing it later leaves past months alone", () => {
    const limits = [{ categoryId: "food", month: "2026-09-01", budget: 1000 }];
    const expenses = [expense(300, "2026-10-05", "food"), expense(1200, "2026-11-05", "food")];
    const october = budgetFor("2026-10-01", categories, limits, expenses);
    expect(october).toMatchObject({ budget: 1000, spent: 300, left: 700 });

    const changed = [...limits, { categoryId: "food", month: "2026-12-01", budget: 5000 }];
    expect(budgetFor("2026-10-01", categories, changed, expenses)).toEqual(october);
    expect(budgetFor("2026-12-01", categories, changed, expenses)).toMatchObject({ budget: 5000 });
    // A removed limit holds from its month on.
    expect(budgetFor("2026-12-01", categories, [...limits, { categoryId: "food", month: "2026-12-01", budget: null }], expenses).rows[0].budget).toBeNull();
  });

  it("lists past months newest first with budget, spent and saved, skipping empty ones", () => {
    const limits = [{ categoryId: "food", month: "2026-09-01", budget: 1000 }, { categoryId: "food", month: "2026-12-01", budget: 5000 }];
    const expenses = [expense(300, "2026-10-05", "food"), expense(1200, "2026-11-05", "food"), expense(10, "2026-12-02", "fun")];
    const history = budgetHistory("2026-12-01", categories, limits, expenses);
    expect(history.map(({ month, budget, spent, left }) => ({ month, budget, spent, left }))).toEqual([
      { month: "2026-11-01", budget: 1000, spent: 1200, left: -200 },
      { month: "2026-10-01", budget: 1000, spent: 300, left: 700 },
      { month: "2026-09-01", budget: 1000, spent: 0, left: 1000 },
    ]);
    expect(history[0].rows.map((row) => row.id)).toEqual(["food"]); // Fun had nothing in November
    expect(budgetHistory("2026-12-01", categories, [], [])).toEqual([]);
  });
});

const links = { setAsideBillId: null, setAsideDebtId: null, setAsideGoalId: null, setAsideInstallmentId: null };
const spend = (over: Partial<InsightEntry>): InsightEntry => ({ type: "expense", amount: 100, date: "2026-11-05", categoryId: null, billId: null, debtId: null, installmentId: null, accountId: "bank", toAccountId: null, toName: null, received: false, ...links, ...over });
const outside = new Set(["jar"]);

describe("outsideNetWorth", () => {
  it("collects the ids of accounts left out of net worth", () => {
    expect(outsideNetWorth([{ id: "bank", includeInNetWorth: true }, { id: "jar", includeInNetWorth: false }])).toEqual(new Set(["jar"]));
  });
});

describe("spentAmount", () => {
  it("counts an expense from a net-worth account", () => {
    expect(spentAmount(spend({}), outside)).toBe(100);
  });
  it("counts nothing for income", () => {
    expect(spentAmount(spend({ type: "income" }), outside)).toBe(0);
  });
  it("counts nothing for an expense paid from an outside account", () => {
    expect(spentAmount(spend({ accountId: "jar" }), outside)).toBe(0);
  });
  it("counts a transfer to someone else", () => {
    expect(spentAmount(spend({ type: "transfer", toName: "Mom" }), outside)).toBe(100);
  });
  it("counts a transfer, a set-aside included, to an outside account", () => {
    expect(spentAmount(spend({ type: "transfer", toAccountId: "jar", setAsideBillId: "b" }), outside)).toBe(100);
  });
  it("counts nothing for a transfer between two net-worth accounts", () => {
    expect(spentAmount(spend({ type: "transfer", toAccountId: "wallet" }), outside)).toBe(0);
  });
  it("counts nothing for a transfer out of an outside account", () => {
    expect(spentAmount(spend({ type: "transfer", accountId: "jar", toAccountId: "bank" }), outside)).toBe(0);
    expect(spentAmount(spend({ type: "transfer", accountId: "jar", toName: "Mom" }), outside)).toBe(0);
  });
});

describe("spendName", () => {
  const categories = [{ id: "food", name: "Food" }];
  it("names an expense by category, else by what it pays", () => {
    expect(spendName(spend({ categoryId: "food" }), categories)).toBe("Food");
    expect(spendName(spend({ billId: "b" }), categories)).toBe("Bills");
    expect(spendName(spend({}), categories)).toBe("Uncategorized");
  });
  it("names a transfer by its set-aside kind, else Transfers out", () => {
    expect(spendName(spend({ type: "transfer", setAsideBillId: "b" }), categories)).toBe("Bills");
    expect(spendName(spend({ type: "transfer", setAsideDebtId: "d" }), categories)).toBe("Debts");
    expect(spendName(spend({ type: "transfer", setAsideInstallmentId: "i" }), categories)).toBe("Installments");
    expect(spendName(spend({ type: "transfer", setAsideGoalId: "g" }), categories)).toBe("Goals");
    expect(spendName(spend({ type: "transfer", toName: "Mom" }), categories)).toBe("Transfers out");
  });
});

describe("monthTotals", () => {
  it("sums income and spent inside the month", () => {
    expect(monthTotals("2026-11-01", [
      spend({ type: "income", amount: 1000, date: "2026-11-01" }),
      spend({ type: "income", amount: 500, date: "2026-12-01" }), // next month
      spend({ amount: 200, date: "2026-11-30" }),
      spend({ amount: 300, date: "2026-10-31" }), // last month
      spend({ type: "transfer", amount: 400, date: "2026-11-15", toAccountId: "wallet" }), // between net-worth accounts
    ], outside)).toEqual({ income: 1000, spent: 200 });
  });

  it("leaves received money out of income, and a transfer from an outside account is not income", () => {
    expect(monthTotals("2026-11-01", [
      spend({ type: "income", amount: 1000 }),
      spend({ type: "income", amount: 700, received: true }), // a friend paying back
      spend({ type: "transfer", amount: 400, accountId: "jar", toAccountId: "bank" }),
    ], outside)).toEqual({ income: 1000, spent: 0 });
  });

  it("counts a transfer to someone else as spent", () => {
    expect(monthTotals("2026-11-01", [spend({ type: "transfer", amount: 30000, date: "2026-11-15", toName: "Mom" })], outside)).toEqual({ income: 0, spent: 30000 });
  });

  it("counts a set-aside once, in its own month, when the bill is later paid from the account it went to", () => {
    const entries = [
      spend({ type: "transfer", amount: 1000, date: "2026-11-02", toAccountId: "jar", setAsideBillId: "b" }),
      spend({ amount: 1000, date: "2026-12-10", accountId: "jar", billId: "b" }),
    ];
    expect(monthTotals("2026-11-01", entries, outside).spent).toBe(1000);
    expect(monthTotals("2026-12-01", entries, outside).spent).toBe(0);
  });
});

describe("netWorthCheck", () => {
  const accounts = [
    { id: "bank", startingBalance: 1_000_000, includeInNetWorth: true },
    { id: "wallet", startingBalance: 0, includeInNetWorth: true },
    { id: "jar", startingBalance: 50_000, includeInNetWorth: false },
  ];
  const novEntries = [
    spend({ type: "income", amount: 100_000 }),
    spend({ type: "income", amount: 20_000, received: true }),
    spend({ amount: 30_000 }),
    spend({ type: "transfer", amount: 10_000, toName: "Mom" }),
    spend({ type: "transfer", amount: 5_000, toAccountId: "jar", setAsideBillId: "b" }),
    spend({ type: "transfer", amount: 7_000, accountId: "jar", toAccountId: "bank" }),
    spend({ amount: 2_000, accountId: "jar" }), // paid from the set-aside: not spent again
    spend({ type: "transfer", amount: 4_000, toAccountId: "wallet" }),
    spend({ type: "income", amount: 9_000, accountId: "jar" }), // lands outside net worth: not expected
  ];

  it("holds when the change in net worth equals income + received − spent, whatever the other months hold", () => {
    const entries = [...novEntries, spend({ amount: 777_000, date: "2026-10-31" }), spend({ amount: 555, date: "2026-12-01" })];
    expect(netWorthCheck("2026-11-01", accounts, entries, outside)).toEqual({ change: 82_000, expected: 82_000, off: 0 });
  });

  it("reports the difference when an entry counts one way in the balances and another in the figures", () => {
    // Both a To account and a "someone else" name: the balances move money between two accounts, spent counts it as gone.
    const odd = spend({ type: "transfer", amount: 3_000, toAccountId: "wallet", toName: "Mom" });
    expect(netWorthCheck("2026-11-01", accounts, [...novEntries, odd], outside)).toEqual({ change: 82_000, expected: 79_000, off: 3_000 });
  });

  it("holds for a month with no entries", () => {
    expect(netWorthCheck("2026-11-01", accounts, [], outside)).toEqual({ change: 0, expected: 0, off: 0 });
  });
});

describe("periodTotals", () => {
  const plain = { accountId: "bank", toAccountId: null, received: false };
  it("sums and counts each type for today, this month and all time", () => {
    const totals = periodTotals([
      { ...plain, type: "expense", amount: 100, date: "2026-12-05" },
      { ...plain, type: "expense", amount: 200, date: "2026-12-01" }, // earlier this month
      { ...plain, type: "expense", amount: 400, date: "2026-11-30" }, // last month
      { ...plain, type: "income", amount: 1000, date: "2026-12-05" },
      { ...plain, type: "transfer", amount: 50, date: "2026-12-02" },
    ], "2026-12-05", outside);
    expect(totals.today).toEqual({ expense: { sum: 100, count: 1 }, income: { sum: 1000, count: 1 }, transfer: { sum: 0, count: 0 }, received: { sum: 0, count: 0 } });
    expect(totals.month.expense).toEqual({ sum: 300, count: 2 });
    expect(totals.month.transfer).toEqual({ sum: 50, count: 1 });
    expect(totals.all.expense).toEqual({ sum: 700, count: 3 });
  });

  it("counts received income and a transfer from an outside account into net worth as received, apart from income", () => {
    const base = { date: "2026-12-05", accountId: "bank", toAccountId: null, received: false };
    const totals = periodTotals([
      { ...base, type: "income", amount: 1000 },
      { ...base, type: "income", amount: 300, received: true },
      { ...base, type: "transfer", amount: 200, accountId: "jar", toAccountId: "bank" }, // outside to net worth
      { ...base, type: "transfer", amount: 50, toAccountId: "jar" }, // net worth to outside: not received
    ], "2026-12-05", outside);
    expect(totals.today.income).toEqual({ sum: 1000, count: 1 });
    expect(totals.today.received).toEqual({ sum: 500, count: 2 });
    expect(totals.today.transfer).toEqual({ sum: 250, count: 2 });
  });

  it("is all zeros with no entries", () => {
    expect(periodTotals([], "2026-12-05", outside).all.income).toEqual({ sum: 0, count: 0 });
  });
});

describe("billsDueSoon", () => {
  it("counts overdue bills and those due within 7 days, with what's left this cycle", () => {
    expect(billsDueSoon([
      { nextDueDate: "2026-11-01", amount: 1000, paid: 0 }, // overdue
      { nextDueDate: "2026-11-20", amount: 500, paid: 200 }, // day 7, part paid
      { nextDueDate: "2026-11-21", amount: 900, paid: 0 }, // day 8
    ], "2026-11-13")).toEqual({ count: 2, left: 1300 });
    expect(billsDueSoon([{ nextDueDate: "2026-12-03", amount: 100, paid: 0 }], "2026-11-28")).toEqual({ count: 1, left: 100 }); // across months
  });
});

describe("monthRange", () => {
  it("ends on the month's last day, including 28/29-day Februaries and December", () => {
    expect(monthRange("2026-11-01")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthRange("2026-01-01").to).toBe("2026-01-31");
    expect(monthRange("2026-02-01").to).toBe("2026-02-28");
    expect(monthRange("2028-02-01").to).toBe("2028-02-29");
    expect(monthRange("2026-12-01").to).toBe("2026-12-31");
  });

  it("puts Manila's 2026-11-30 inside November and 2026-12-01 outside it", () => {
    const { from, to } = monthRange(manilaMonth(new Date("2026-11-30T15:00:00Z"))); // Nov 30, 23:00 in Manila
    expect(from).toBe("2026-11-01");
    expect("2026-11-30" >= from && "2026-11-30" <= to).toBe(true);
    expect("2026-12-01" <= to).toBe(false);
  });
});

describe("parseRange", () => {
  it("keeps real dates, drops junk, and ignores an inverted pair", () => {
    expect(parseRange("2026-11-01", "2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(parseRange("2026-11-05", undefined)).toEqual({ from: "2026-11-05", to: undefined });
    expect(parseRange("2026-02-30", "nope")).toEqual({ from: undefined, to: undefined });
    expect(parseRange("2026-11-30", "2026-11-01")).toEqual({});
  });
});

describe("accountHistory", () => {
  it("gives the balance after each entry and ends at balanceOf", () => {
    const account = { id: a, startingBalance: 100000 };
    const mine = entries.filter((e) => e.accountId === a || e.toAccountId === a);
    const history = accountHistory(account, mine);
    expect(history.map((h) => h.change)).toEqual(mine.map((e) => balanceOf({ id: a, startingBalance: 0 }, [e])));
    expect(history.at(-1)!.balanceAfter).toBe(balanceOf(account, entries));
  });

  it("is empty when there are no entries", () => {
    expect(accountHistory({ id: a, startingBalance: 700 }, [])).toEqual([]);
  });
});

describe("formatDate", () => {
  it("writes a date-only string in words, without shifting the day", () => {
    expect(formatDate("2027-01-02")).toBe("Jan 2, 2027");
    expect(formatDate("2026-12-31")).toBe("Dec 31, 2026");
    expect(formatDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(formatDate("2028-02-29")).toBe("Feb 29, 2028");
  });
});

describe("formatTime", () => {
  it("reads the moment on the Manila clock, across UTC midnight", () => {
    expect(formatTime(new Date("2026-11-15T16:30:00Z"))).toBe("12:30 AM");
    expect(formatTime(new Date("2026-11-15T07:42:00Z"))).toBe("3:42 PM");
  });
});

describe("balancesAfterEdit", () => {
  const accounts = [{ id: a, name: "Cash", startingBalance: 0 }, { id: b, name: "Bank", startingBalance: 0 }];
  const log: (Entry & { id: string })[] = [
    { id: "i", type: "income", amount: 50000, accountId: a, toAccountId: null },
    { id: "e", type: "expense", amount: 20000, accountId: a, toAccountId: null },
    { id: "t", type: "transfer", amount: 10000, accountId: a, toAccountId: b },
  ];

  it("passes when every account stays at zero or above", () => {
    expect(balancesAfterEdit(accounts, log, "e", { ...log[1], amount: 40000 })).toBeUndefined();
    expect(balancesAfterEdit(accounts, log, "e", log[1])).toBeUndefined();
  });

  it("refuses raising an expense past what the account holds, and says where it ends", () => {
    expect(balancesAfterEdit(accounts, log, "e", { ...log[1], amount: 50000 })).toEqual({ name: "Cash", balance: -10000 });
  });

  it("refuses moving an income away from an account that already spent it", () => {
    expect(balancesAfterEdit(accounts, log, "i", { ...log[0], accountId: b })).toEqual({ name: "Cash", balance: -30000 });
  });

  it("moves the credit when a transfer's target changes", () => {
    const toCash: Entry = { type: "transfer", amount: 10000, accountId: b, toAccountId: a };
    expect(balancesAfterEdit(accounts, log, "t", toCash)).toEqual({ name: "Bank", balance: -10000 });
  });

  it("takes a transfer to a name out of one side only", () => {
    expect(balancesAfterEdit(accounts, log, "t", { ...log[2], toAccountId: null })).toBeUndefined();
    expect(balancesAfterEdit(accounts, log, "t", { ...log[2], toAccountId: null, amount: 40000 })).toEqual({ name: "Cash", balance: -10000 });
  });
});

describe("isLinked", () => {
  const none = { billId: null, debtId: null, installmentId: null };
  it("is true when a bill, debt or installment made the entry", () => {
    expect(isLinked(none)).toBe(false);
    for (const key of Object.keys(none)) expect(isLinked({ ...none, [key]: "x" })).toBe(true);
  });
});

describe("setAsideOf", () => {
  const none = { setAsideBillId: null, setAsideDebtId: null, setAsideGoalId: null, setAsideInstallmentId: null };
  it("is null when nothing is set aside", () => {
    expect(setAsideOf(none)).toBeNull();
  });

  it("names the kind and id of the one link", () => {
    expect(setAsideOf({ ...none, setAsideBillId: "a" })).toEqual({ kind: "bill", id: "a" });
    expect(setAsideOf({ ...none, setAsideDebtId: "a" })).toEqual({ kind: "debt", id: "a" });
    expect(setAsideOf({ ...none, setAsideInstallmentId: "a" })).toEqual({ kind: "installment", id: "a" });
    expect(setAsideOf({ ...none, setAsideGoalId: "a" })).toEqual({ kind: "goal", id: "a" });
  });

  it("does not make a transfer linked", () => {
    expect(isLinked({ billId: null, debtId: null, installmentId: null, ...{ setAsideBillId: "a" } })).toBe(false);
  });
});

describe("previousMonth", () => {
  it("steps back across a year boundary", () => {
    expect(previousMonth("2026-11-01")).toBe("2026-10-01");
    expect(previousMonth("2026-01-01")).toBe("2025-12-01");
  });
});

describe("monthChange", () => {
  it("is the rounded percent against last month", () => {
    expect(monthChange(38000, 33929)).toBe(12);
    expect(monthChange(125000, 10000)).toBe(1150);
    expect(monthChange(50, 100)).toBe(-50);
  });

  it("is null when last month had nothing", () => {
    expect(monthChange(20000, 0)).toBeNull();
    expect(monthChange(0, 0)).toBeNull();
  });
});

describe("billStatus", () => {
  it("is overdue before today, soon through three days out, then upcoming", () => {
    expect(billStatus("2026-11-15", "2026-11-16")).toBe("overdue");
    expect(billStatus("2026-11-16", "2026-11-16")).toBe("soon");
    expect(billStatus("2026-11-19", "2026-11-16")).toBe("soon");
    expect(billStatus("2026-11-20", "2026-11-16")).toBe("upcoming");
  });

  it("counts days across a month boundary", () => {
    expect(billStatus("2026-12-01", "2026-11-29")).toBe("soon");
    expect(billStatus("2026-12-03", "2026-11-29")).toBe("upcoming");
  });
});

describe("spendingByCategory", () => {
  const categories = [{ id: "food", name: "Food" }, { id: "fun", name: "Fun" }];
  const entry = spend;

  it("groups by category, names payments by what they pay, and sorts biggest first", () => {
    const entries = [
      entry({ categoryId: "fun", amount: 300 }), entry({ categoryId: "food", amount: 200 }), entry({ categoryId: "food", amount: 400 }),
      entry({ billId: "b", amount: 50 }), entry({ debtId: "d", amount: 60 }), entry({ installmentId: "i", amount: 70 }), entry({ amount: 10 }),
    ];
    expect(spendingByCategory("2026-11-01", entries, categories, outside)).toEqual([
      { name: "Food", amount: 600 }, { name: "Fun", amount: 300 }, { name: "Installments", amount: 70 },
      { name: "Debts", amount: 60 }, { name: "Bills", amount: 50 }, { name: "Uncategorized", amount: 10 },
    ]);
  });

  it("leaves out other months, income and transfers, and a deleted category becomes Uncategorized", () => {
    const entries = [
      entry({ date: "2026-10-31", categoryId: "food" }), entry({ date: "2026-12-01", categoryId: "food" }),
      entry({ type: "income", categoryId: "food" }), entry({ type: "transfer", toAccountId: "wallet" }), entry({ categoryId: "gone", amount: 5 }),
    ];
    expect(spendingByCategory("2026-11-01", entries, categories, outside)).toEqual([{ name: "Uncategorized", amount: 5 }]);
  });

  it("groups a transfer by its For item, else as Transfers out", () => {
    const entries = [
      entry({ type: "transfer", toAccountId: "jar", setAsideBillId: "b", amount: 500 }), entry({ type: "transfer", toAccountId: "jar", setAsideGoalId: "g", amount: 400 }),
      entry({ type: "transfer", toName: "Mom", amount: 300 }), entry({ type: "transfer", toAccountId: "jar", setAsideDebtId: "d", amount: 200 }),
      entry({ type: "transfer", toAccountId: "jar", setAsideInstallmentId: "i", amount: 100 }),
    ];
    expect(spendingByCategory("2026-11-01", entries, categories, outside).map((r) => r.name)).toEqual(["Bills", "Goals", "Transfers out", "Debts", "Installments"]);
  });

  it("is empty for a month with no expenses", () => {
    expect(spendingByCategory("2026-11-01", [], categories, outside)).toEqual([]);
  });
});

describe("monthlyTrend", () => {
  it("returns six months ending at the month, oldest first, with zeros for gaps and transfers between net-worth accounts left out", () => {
    const entries: InsightEntry[] = [
      spend({ type: "income", amount: 1000, date: "2026-11-02" }),
      spend({ amount: 400, date: "2026-09-10" }),
      spend({ type: "transfer", amount: 999, date: "2026-11-03", toAccountId: "wallet" }),
      spend({ type: "transfer", amount: 250, date: "2026-10-03", toAccountId: "jar" }),
    ];
    const trend = monthlyTrend("2026-11-01", entries, outside);
    expect(trend.map((t) => t.month)).toEqual(["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"]);
    expect(trend.map((t) => [t.income, t.spent])).toEqual([[0, 0], [0, 0], [0, 0], [0, 400], [0, 250], [1000, 0]]);
  });

  it("crosses a year", () => {
    expect(monthlyTrend("2027-02-01", [], outside).map((t) => t.month)).toEqual(["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
  });
});

describe("likePattern", () => {
  it("wraps the trimmed text in wildcards", () => {
    expect(likePattern("  jolli ")).toBe("%jolli%");
  });
  it("escapes %, _ and backslash so they match literally", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("debtLeft", () => {
  const money = (centavos: number) => `₱${centavos / 100}`;

  it("says what is left to pay or receive", () => {
    expect(debtLeft(800000, false, money)).toBe("₱8000 left to pay");
    expect(debtLeft(300000, true, money)).toBe("₱3000 left to receive");
  });

  it("says paid off or collected when nothing is left", () => {
    expect(debtLeft(0, false, money)).toBe("Paid off");
    expect(debtLeft(0, true, money)).toBe("Collected");
  });
});

describe("parseItems", () => {
  it("returns the items in centavos and their sum", () => {
    expect(parseItems([" Rice ", "Eggs"], ["320", "120.50"])).toEqual({ items: [{ name: "Rice", amount: 32000 }, { name: "Eggs", amount: 12050 }], total: 44050 });
  });

  it("refuses fewer than 2, more than 30, a blank name or a bad amount", () => {
    expect(parseItems(["Rice"], ["320"])).toHaveProperty("error");
    expect(parseItems(Array(31).fill("x"), Array(31).fill("1"))).toHaveProperty("error");
    expect(parseItems(["Rice", " "], ["320", "5"])).toHaveProperty("error");
    expect(parseItems(["Rice", "Eggs"], ["320", "0"])).toHaveProperty("error");
    expect(parseItems(["Rice", "Eggs"], ["320", "-5"])).toHaveProperty("error");
  });
});

describe("findLookAlike", () => {
  const row = { accountId: "a", amount: 84000, direction: "out", date: "2026-12-17" } as const;
  const entry = { type: "expense", amount: 84000, date: "2026-12-17", accountId: "a", toAccountId: null, payee: "Mom" } as const;

  it("matches an outgoing row to an expense or a transfer from the same account", () => {
    expect(findLookAlike(row, [entry])).toEqual({ label: "Mom", date: "2026-12-17" });
    expect(findLookAlike(row, [{ ...entry, type: "transfer", payee: null, toAccountId: "b" }])).toEqual({ label: "transfer", date: "2026-12-17" });
  });

  it("matches an incoming row to income in the account or a transfer into it", () => {
    const into = { ...row, direction: "in" } as const;
    expect(findLookAlike(into, [{ ...entry, type: "income" }])).toBeDefined();
    expect(findLookAlike(into, [{ ...entry, type: "transfer", accountId: "b", toAccountId: "a" }])).toBeDefined();
    expect(findLookAlike(into, [entry])).toBeUndefined(); // an expense is not a deposit
    expect(findLookAlike(into, [{ ...entry, type: "transfer", toAccountId: "b" }])).toBeUndefined(); // it left this account
  });

  it("allows 1 day either way, not 2", () => {
    expect(findLookAlike(row, [{ ...entry, date: "2026-12-16" }])).toBeDefined();
    expect(findLookAlike(row, [{ ...entry, date: "2026-12-18" }])).toBeDefined();
    expect(findLookAlike(row, [{ ...entry, date: "2026-12-15" }])).toBeUndefined();
    expect(findLookAlike(row, [{ ...entry, date: "2026-12-19" }])).toBeUndefined();
  });

  it("counts days across month and year edges", () => {
    expect(findLookAlike({ ...row, date: "2027-01-01" }, [{ ...entry, date: "2026-12-31" }])).toBeDefined();
    expect(findLookAlike({ ...row, date: "2027-01-01" }, [{ ...entry, date: "2026-12-30" }])).toBeUndefined();
    expect(findLookAlike({ ...row, date: "2026-03-01" }, [{ ...entry, date: "2026-02-28" }])).toBeDefined();
  });

  it("ignores another account or amount", () => {
    expect(findLookAlike(row, [{ ...entry, accountId: "b" }])).toBeUndefined();
    expect(findLookAlike(row, [{ ...entry, amount: 84001 }])).toBeUndefined();
  });
});

describe("weekRange", () => {
  it("runs Monday to Sunday, across a month end and a year end", () => {
    expect(weekRange("2026-12-23")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(weekRange("2026-12-21")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(weekRange("2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(weekRange("2026-12-31")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
});

describe("weekTotals", () => {
  const e = (type: "income" | "expense", amount: number, date: string, received = false) => ({ type, amount, date, accountId: "a", toAccountId: null, toName: null, received });
  it("counts both ends of the week, leaves out received money and other weeks", () => {
    expect(weekTotals("2026-12-21", "2026-12-27", [e("income", 100, "2026-12-21"), e("income", 50, "2026-12-27"), e("income", 7, "2026-12-22", true), e("expense", 30, "2026-12-27"), e("expense", 9, "2026-12-28"), e("expense", 9, "2026-12-20")], new Set())).toEqual({ income: 150, spent: 30 });
  });
});
