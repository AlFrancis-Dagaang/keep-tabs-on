import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, budgetMonths, categories, transactions } from "../db/schema";
import { loadBalances } from "./balances";
import { withUser } from "./db";
import { limitRow, removeAccount, restoreLimit, setLimit, writeAccount } from "./manage";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const month = "2026-12-01";
const fields = { name: "GCash", sender: null, balance: 5_000, includeInNetWorth: true, icon: null };

// Runs against the dev database as app_user, like entries.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("setLimit and the account writes", () => {
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(budgetMonths).where(eq(budgetMonths.userId, userId));
      await tx.delete(categories).where(eq(categories.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
    });

  it("sets, replaces and clears this month's limit, and restores what was there", async () => {
    const user = randomUUID();
    try {
      const [food] = await withUser(user, (tx) => tx.insert(categories).values([{ userId: user, name: "Food", kind: "spending" }, { userId: user, name: "Pay", kind: "income" }]).returning());
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toBeUndefined();
      expect(await withUser(user, (tx) => setLimit(tx, user, food.id, 500_000, month))).toBe(true);
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toEqual({ budget: 500_000 });
      await withUser(user, (tx) => setLimit(tx, user, food.id, 600_000, month));
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toEqual({ budget: 600_000 });
      await withUser(user, (tx) => setLimit(tx, user, food.id, null, month));
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toEqual({ budget: null });
      await withUser(user, (tx) => restoreLimit(tx, user, food.id, month, { budget: 500_000 }));
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toEqual({ budget: 500_000 });
      await withUser(user, (tx) => restoreLimit(tx, user, food.id, month, undefined));
      expect(await withUser(user, (tx) => limitRow(tx, user, food.id, month))).toBeUndefined();
    } finally {
      await cleanup(user);
    }
  });

  it("gives no limit to an income category or another user's category", async () => {
    const user = randomUUID();
    const other = randomUUID();
    try {
      const [income] = await withUser(user, (tx) => tx.insert(categories).values({ userId: user, name: "Pay", kind: "income" }).returning());
      const [theirs] = await withUser(other, (tx) => tx.insert(categories).values({ userId: other, name: "Food", kind: "spending" }).returning());
      expect(await withUser(user, (tx) => setLimit(tx, user, income.id, 1_000, month))).toBe(false);
      expect(await withUser(user, (tx) => setLimit(tx, user, theirs.id, 1_000, month))).toBe(false);
    } finally {
      await cleanup(user);
      await cleanup(other);
    }
  });

  it("adds an account, sets a balance without touching entries, and removes it only while no entry uses it", async () => {
    const user = randomUUID();
    try {
      await withUser(user, (tx) => writeAccount(tx, user, undefined, fields));
      const [account] = (await withUser(user, (tx) => loadBalances(tx, user))).accounts;
      expect(account).toMatchObject({ name: "GCash", balance: 5_000 });
      await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "income", amount: 1_000, date: "2026-12-20", accountId: account.id }));
      await withUser(user, (tx) => writeAccount(tx, user, account.id, { ...fields, name: "GCash Main", balance: 9_000, includeInNetWorth: false }));
      const [edited] = (await withUser(user, (tx) => loadBalances(tx, user))).accounts;
      expect(edited).toMatchObject({ name: "GCash Main", balance: 9_000, includeInNetWorth: false });
      expect(await withUser(user, (tx) => removeAccount(tx, user, account.id))).toBe("Remove its entries in Activity first.");
      await withUser(user, (tx) => tx.delete(transactions).where(eq(transactions.userId, user)));
      expect(await withUser(user, (tx) => removeAccount(tx, user, account.id))).toBeUndefined();
      expect((await withUser(user, (tx) => loadBalances(tx, user))).accounts).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });
});
