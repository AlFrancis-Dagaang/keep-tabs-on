import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, pendingImports, transactions } from "../db/schema";
import { loadBalances } from "./balances";
import { withUser } from "./db";
import { monthTotals, netWorth, outsideNetWorth } from "./money";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const row = (userId: string, accountId: string, externalId: string | null) =>
  ({ userId, source: "gmail", accountId, amount: 84_000, direction: "out", date: "2026-12-17", originalText: "text", externalId }) as const;

// Runs against the dev database as app_user, like rls.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("pending imports", () => {
  async function setup(userId: string) {
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Pending test", startingBalance: 500_000 }).returning());
    await withUser(userId, (tx) => tx.insert(transactions).values({ userId, type: "expense", amount: 20_000, date: "2026-12-10", accountId: account.id }));
    return account;
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
    });

  it("changes no balance, net worth or monthly total", async () => {
    const user = randomUUID();
    const account = await setup(user);
    const figures = () =>
      withUser(user, async (tx) => {
        const { accounts: list, entries } = await loadBalances(tx, user);
        return { balances: list.map((a) => a.balance), netWorth: netWorth(list), month: monthTotals("2026-12-01", entries, outsideNetWorth(list)) };
      });
    try {
      const before = await figures();
      await withUser(user, (tx) => tx.insert(pendingImports).values(row(user, account.id, null)));
      expect(await figures()).toEqual(before);
      expect(before.balances).toEqual([480_000]);
    } finally {
      await cleanup(user);
    }
  });

  it("allows many rows without an external id, refuses the same id twice, and lets another user reuse it", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const accountA = await setup(a);
    const accountB = await setup(b);
    try {
      await withUser(a, (tx) => tx.insert(pendingImports).values([row(a, accountA.id, null), row(a, accountA.id, null)]));
      await withUser(a, (tx) => tx.insert(pendingImports).values(row(a, accountA.id, "gmail-1")));
      await expect(withUser(a, (tx) => tx.insert(pendingImports).values(row(a, accountA.id, "gmail-1")))).rejects.toThrow();
      await withUser(b, (tx) => tx.insert(pendingImports).values(row(b, accountB.id, "gmail-1")));
    } finally {
      await cleanup(a);
      await cleanup(b);
    }
  });

  it("does not stop an account with pending rows from being deleted, and removes them with it", async () => {
    const user = randomUUID();
    const [account] = await withUser(user, (tx) => tx.insert(accounts).values({ userId: user, name: "Pending test" }).returning());
    await withUser(user, (tx) => tx.insert(pendingImports).values(row(user, account.id, null)));
    await withUser(user, (tx) => tx.delete(accounts).where(eq(accounts.id, account.id)));
    expect(await withUser(user, (tx) => tx.select().from(pendingImports))).toEqual([]);
  });
});
