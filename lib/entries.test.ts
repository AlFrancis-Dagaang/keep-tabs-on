import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, categories, pendingImports, transactions } from "../db/schema";
import { withUser } from "./db";
import { removeEntry, writeEntry } from "./entries";
import { formatMoney } from "./money";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const money = (centavos: number) => formatMoney(centavos, "PHP");

// Runs against the dev database as app_user, like ingest.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("writeEntry and removeEntry", () => {
  async function setup(userId: string) {
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Entries test", startingBalance: 10_000 }).returning());
    const [category] = await withUser(userId, (tx) => tx.insert(categories).values({ userId, name: "Food", kind: "spending" }).returning());
    const [pending] = await withUser(userId, (tx) => tx.insert(pendingImports).values({ userId, source: "paste", accountId: account.id, amount: 4_000, direction: "out", date: "2026-12-22", originalText: "t" }).returning());
    return { account, category, pending };
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(categories).where(eq(categories.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
    });
  const expense = (accountId: string, categoryId: string, amount: number) => ({ type: "expense" as const, accountId, categoryId, amount, date: "2026-12-22", payee: null, note: null });

  it("saves a pending row's entry and links them", async () => {
    const user = randomUUID();
    const { account, category, pending } = await setup(user);
    try {
      const { errors, saved, entryId } = await withUser(user, (tx) => writeEntry(tx, user, money, { entry: expense(account.id, category.id, 4_000), setAside: "", received: false, pendingId: pending.id }));
      expect(errors).toBeUndefined();
      expect(saved?.balances).toEqual([{ name: "Entries test", now: money(6_000) }]);
      const [row] = await withUser(user, (tx) => tx.select().from(pendingImports).where(eq(pendingImports.id, pending.id)));
      expect(row).toMatchObject({ status: "confirmed", entryId });
    } finally {
      await cleanup(user);
    }
  });

  it("saves money received from someone with no category, and refuses a category-less expense", async () => {
    const user = randomUUID();
    const { account } = await setup(user);
    const income = { type: "income" as const, accountId: account.id, categoryId: null, amount: 5_000, date: "2026-12-22", payee: "Mom", note: null };
    try {
      const { errors, saved } = await withUser(user, (tx) => writeEntry(tx, user, money, { entry: income, setAside: "", received: true }));
      expect(errors).toBeUndefined();
      expect(saved?.balances).toEqual([{ name: "Entries test", now: money(15_000) }]);
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toMatchObject([{ type: "income", received: true, categoryId: null, payee: "Mom" }]);
      const own = await withUser(user, (tx) => writeEntry(tx, user, money, { entry: income, setAside: "", received: false }));
      expect(own.errors?.categoryId).toBe("Pick a category.");
      const spent = await withUser(user, (tx) => writeEntry(tx, user, money, { entry: { ...income, type: "expense" }, setAside: "", received: true }));
      expect(spent.errors?.categoryId).toBe("Pick a category.");
    } finally {
      await cleanup(user);
    }
  });

  it("refuses to go below zero and leaves the pending row pending", async () => {
    const user = randomUUID();
    const { account, category, pending } = await setup(user);
    try {
      const { errors } = await withUser(user, (tx) => writeEntry(tx, user, money, { entry: expense(account.id, category.id, 10_001), setAside: "", received: false, pendingId: pending.id }));
      expect(errors?.amount).toBe(`Only ${money(10_000)} in Entries test.`);
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toEqual([]);
      expect((await withUser(user, (tx) => tx.select().from(pendingImports)))[0].status).toBe("pending");
    } finally {
      await cleanup(user);
    }
  });

  it("refuses to remove income that is already spent", async () => {
    const user = randomUUID();
    const { account, category } = await setup(user);
    try {
      const [income] = await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "income", amount: 5_000, date: "2026-12-20", accountId: account.id }).returning());
      await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "expense", amount: 12_000, date: "2026-12-21", accountId: account.id, categoryId: category.id }));
      const { error } = await withUser(user, (tx) => removeEntry(tx, user, money, income.id));
      expect(error).toBe(`Entries test has only ${money(3_000)} left, so this can't be undone.`);
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toHaveLength(2);
    } finally {
      await cleanup(user);
    }
  });

  it("removes an entry that can be undone", async () => {
    const user = randomUUID();
    const { account, category } = await setup(user);
    try {
      const [entry] = await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "expense", amount: 2_000, date: "2026-12-21", accountId: account.id, categoryId: category.id }).returning());
      expect((await withUser(user, (tx) => removeEntry(tx, user, money, entry.id))).error).toBeUndefined();
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });
});
