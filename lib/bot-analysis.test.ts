import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze, buildSummary, maxSummary, numbersOk } from "./bot-analysis";
import { formatMoney, type InsightEntry } from "./money";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const money = (centavos: number) => formatMoney(centavos, "PHP");
const entry = (fields: Partial<InsightEntry>): InsightEntry => ({
  type: "expense", amount: 0, date: "2026-12-10", categoryId: null, billId: null, debtId: null, installmentId: null, received: false, accountId: "a1", toAccountId: null, toName: null,
  setAsideBillId: null, setAsideDebtId: null, setAsideGoalId: null, setAsideInstallmentId: null, ...fields,
});
const base = {
  today: "2026-12-23",
  categories: [{ id: "c1", name: "Food", kind: "spending" as const }, { id: "c2", name: "Fun", kind: "spending" as const }],
  limits: [{ categoryId: "c1", month: "2026-12-01", budget: 150_000 }],
  accounts: [{ id: "a1", name: "Bank", balance: 400_000, includeInNetWorth: true }],
  setAside: new Map<string | null, number>([["a1", 100_000]]),
  money,
};

describe("buildSummary", () => {
  const entries = [
    entry({ amount: 100_000, categoryId: "c1" }),
    entry({ amount: 20_000, categoryId: "c2", date: "2026-12-12" }),
    entry({ amount: 50_000, categoryId: "c1", date: "2026-11-10" }),
    entry({ type: "income", amount: 900_000, date: "2026-12-01" }),
  ];
  const summary = buildSummary({ ...base, entries });

  it("quotes the app's own figures", () => {
    expect(summary).toContain(`This month so far: income ${money(900_000)}, spent ${money(120_000)}.`);
    expect(summary).toContain(`Last month: income ${money(0)}, spent ${money(50_000)}. Spent changed 140% from last month.`);
    expect(summary).toContain(`Food ${money(100_000)} (last month ${money(50_000)}); Fun ${money(20_000)} (last month ${money(0)})`);
    expect(summary).toContain(`Food spent ${money(100_000)} of ${money(150_000)}, left ${money(50_000)}`);
    expect(summary).toContain(`Bank free to use ${money(300_000)} (balance ${money(400_000)}, set aside ${money(100_000)})`);
  });

  it("stays under the size cap and holds no entry text however much there is", () => {
    const many = Array.from({ length: 5_000 }, (_, n) => ({ ...entry({ amount: 100 + n, categoryId: `c${n % 200}` }), payee: "SECRET-PAYEE", note: "SECRET-NOTE" }));
    const long = buildSummary({
      ...base,
      entries: many,
      categories: Array.from({ length: 200 }, (_, n) => ({ id: `c${n}`, name: `Category number ${n}`, kind: "spending" as const })),
      limits: Array.from({ length: 200 }, (_, n) => ({ categoryId: `c${n}`, month: "2026-12-01", budget: 1_000_000 })),
      accounts: Array.from({ length: 20 }, (_, n) => ({ id: `a${n}`, name: `Account ${n}`, balance: 1_000, includeInNetWorth: true })),
    });
    expect(long.length).toBeLessThanOrEqual(maxSummary);
    expect(long).not.toContain("SECRET");
  });
});

describe("numbersOk", () => {
  const summary = "This month so far: income ₱9,000.00, spent ₱1,200.00. Spent changed 140% from last month.";
  it("accepts a reply that only quotes the summary", () => {
    expect(numbersOk("You spent ₱1,200.00, up 140%.", summary)).toBe(true);
    expect(numbersOk("Food is the biggest category.", summary)).toBe(true);
  });
  it("refuses a figure the summary does not have", () => {
    expect(numbersOk("You spent ₱9,999.00.", summary)).toBe(false);
    expect(numbersOk("Up 150%.", summary)).toBe(false);
  });
});

// The real model, on the same summary shape. Off by default: it needs AI_GATEWAY_API_KEY and the free tier allows 5 calls a minute.
describe.skipIf(!process.env.LIVE_ANALYSIS)("analysis with the real model", () => {
  it("answers from the summary and quotes only its figures", { timeout: 120_000 }, async () => {
    const entries = [
      entry({ amount: 450_000, categoryId: "c1" }),
      entry({ amount: 220_000, categoryId: "c2", date: "2026-12-12" }),
      entry({ amount: 300_000, categoryId: "c1", date: "2026-11-10" }),
      entry({ type: "income", amount: 3_000_000, date: "2026-12-01" }),
    ];
    const summary = buildSummary({ ...base, entries, limits: [{ categoryId: "c1", month: "2026-12-01", budget: 400_000 }] });
    const { text, usage } = await analyze(summary);
    console.log(summary, "\n---\n", text, "\n", usage.inputTokens, "in", usage.outputTokens, "out");
    expect(text).toBeTruthy();
    expect(numbersOk(text!, summary)).toBe(true);
  });
});
