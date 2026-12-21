import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, aiUsage, bills, budgetMonths, categories, debts, goals, installments, pendingImports, transactionItems, transactions } from "../db/schema";
import { withUser } from "./db";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Runs against the real database as app_user, so it proves the policies, not just our filters.
describe.skipIf(!process.env.DATABASE_URL)("RLS", () => {
  it("hides one user's accounts from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [mine] = await withUser(a, (tx) =>
      tx.insert(accounts).values({ userId: a, name: "RLS test", startingBalance: 100 }).returning(),
    );

    try {
      // b gets no filter on user_id here: only the policy stands between b and a's row
      expect(await withUser(b, (tx) => tx.select().from(accounts))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(accounts).set({ name: "taken" }).where(eq(accounts.id, mine.id)).returning())).toEqual([]);
      expect(await withUser(b, (tx) => tx.delete(accounts).where(eq(accounts.id, mine.id)).returning())).toEqual([]);
      await expect(withUser(b, (tx) => tx.insert(accounts).values({ userId: a, name: "planted" }))).rejects.toThrow();

      const seen = await withUser(a, (tx) => tx.select().from(accounts));
      expect(seen).toEqual([expect.objectContaining({ id: mine.id, name: "RLS test", startingBalance: 100 })]);
    } finally {
      await withUser(a, (tx) => tx.delete(accounts).where(eq(accounts.id, mine.id)));
    }
  });

  it("hides one user's categories and entries from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [account] = await withUser(a, (tx) => tx.insert(accounts).values({ userId: a, name: "RLS test" }).returning());
    try {
      const [category] = await withUser(a, (tx) => tx.insert(categories).values({ userId: a, name: "RLS test", kind: "income" }).returning());
      await withUser(a, (tx) =>
        tx.insert(transactions).values({ userId: a, type: "income", amount: 100, date: "2026-11-11", accountId: account.id, categoryId: category.id }),
      );

      expect(await withUser(b, (tx) => tx.select().from(categories))).toEqual([]);
      expect(await withUser(b, (tx) => tx.select().from(transactions))).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(transactions))).toHaveLength(1);
    } finally {
      await withUser(a, async (tx) => {
        await tx.delete(transactions).where(eq(transactions.accountId, account.id));
        await tx.delete(categories).where(eq(categories.userId, a));
        await tx.delete(accounts).where(eq(accounts.id, account.id));
      });
    }
  });

  it("hides one user's expense items from another and removes them with the entry", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [account] = await withUser(a, (tx) => tx.insert(accounts).values({ userId: a, name: "RLS test" }).returning());
    try {
      const [category] = await withUser(a, (tx) => tx.insert(categories).values({ userId: a, name: "RLS test", kind: "spending" }).returning());
      const [entry] = await withUser(a, (tx) =>
        tx.insert(transactions).values({ userId: a, type: "expense", amount: 300, date: "2026-11-11", accountId: account.id, categoryId: category.id }).returning(),
      );
      await withUser(a, (tx) =>
        tx.insert(transactionItems).values([{ userId: a, transactionId: entry.id, name: "Rice", amount: 100, position: 0 }, { userId: a, transactionId: entry.id, name: "Eggs", amount: 200, position: 1 }]),
      );

      expect(await withUser(b, (tx) => tx.select().from(transactionItems))).toEqual([]);
      await expect(withUser(b, (tx) => tx.insert(transactionItems).values({ userId: a, transactionId: entry.id, name: "planted", amount: 1, position: 2 }))).rejects.toThrow();
      expect(await withUser(a, (tx) => tx.select().from(transactionItems))).toHaveLength(2);

      await withUser(a, (tx) => tx.delete(transactions).where(eq(transactions.id, entry.id)));
      expect(await withUser(a, (tx) => tx.select().from(transactionItems))).toEqual([]);
    } finally {
      await withUser(a, async (tx) => {
        await tx.delete(transactions).where(eq(transactions.accountId, account.id));
        await tx.delete(categories).where(eq(categories.userId, a));
        await tx.delete(accounts).where(eq(accounts.id, account.id));
      });
    }
  });

  it("hides one user's bills from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [bill] = await withUser(a, (tx) =>
      tx.insert(bills).values({ userId: a, name: "RLS test", amount: 100, nextDueDate: "2026-11-30", dueDay: 30, repeat: "monthly" }).returning(),
    );
    try {
      expect(await withUser(b, (tx) => tx.select().from(bills))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(bills).set({ amount: 1 }).where(eq(bills.id, bill.id)).returning())).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(bills))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(bills).where(eq(bills.id, bill.id)));
    }
  });

  it("hides one user's installments from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [account] = await withUser(a, (tx) => tx.insert(accounts).values({ userId: a, name: "RLS test" }).returning());
    const [installment] = await withUser(a, (tx) =>
      tx.insert(installments).values({ userId: a, name: "RLS test", monthlyAmount: 100, months: 6, dueDay: 15, nextDueDate: "2026-11-15", accountId: account.id }).returning(),
    );
    try {
      expect(await withUser(b, (tx) => tx.select().from(installments))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(installments).set({ months: 1 }).where(eq(installments.id, installment.id)).returning())).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(installments))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(installments).where(eq(installments.id, installment.id)));
      await withUser(a, (tx) => tx.delete(accounts).where(eq(accounts.id, account.id)));
    }
  });

  it("hides one user's debts from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [debt] = await withUser(a, (tx) =>
      tx.insert(debts).values({ userId: a, name: "RLS test", total: 100, deadline: "2026-12-31" }).returning(),
    );
    try {
      expect(await withUser(b, (tx) => tx.select().from(debts))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(debts).set({ total: 1 }).where(eq(debts.id, debt.id)).returning())).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(debts))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(debts).where(eq(debts.id, debt.id)));
    }
  });

  it("hides one user's goals from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [account] = await withUser(a, (tx) => tx.insert(accounts).values({ userId: a, name: "RLS test" }).returning());
    const [goal] = await withUser(a, (tx) =>
      tx.insert(goals).values({ userId: a, name: "RLS test", target: 100, deadline: "2026-12-31", accountId: account.id }).returning(),
    );
    try {
      expect(await withUser(b, (tx) => tx.select().from(goals))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(goals).set({ target: 1 }).where(eq(goals.id, goal.id)).returning())).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(goals))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(goals).where(eq(goals.id, goal.id)));
      await withUser(a, (tx) => tx.delete(accounts).where(eq(accounts.id, account.id)));
    }
  });

  it("hides one user's budget limits from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [category] = await withUser(a, (tx) => tx.insert(categories).values({ userId: a, name: "RLS test", kind: "spending" }).returning());
    try {
      const [limit] = await withUser(a, (tx) =>
        tx.insert(budgetMonths).values({ userId: a, categoryId: category.id, month: "2026-11-01", budget: 100 }).returning(),
      );
      expect(await withUser(b, (tx) => tx.select().from(budgetMonths))).toEqual([]);
      expect(await withUser(b, (tx) => tx.update(budgetMonths).set({ budget: 1 }).where(eq(budgetMonths.id, limit.id)).returning())).toEqual([]);
      expect(await withUser(a, (tx) => tx.select().from(budgetMonths))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(categories).where(eq(categories.id, category.id))); // cascades to its limits
    }
  });

  it("hides one user's pending imports and AI usage from another", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [account] = await withUser(a, (tx) => tx.insert(accounts).values({ userId: a, name: "RLS test" }).returning());
    try {
      const [pending] = await withUser(a, (tx) =>
        tx.insert(pendingImports).values({ userId: a, source: "paste", accountId: account.id, amount: 100, direction: "out", date: "2026-12-17", originalText: "text" }).returning(),
      );
      const [usage] = await withUser(a, (tx) => tx.insert(aiUsage).values({ userId: a, model: "test", feature: "import-extract" }).returning());

      for (const [table, id] of [[pendingImports, pending.id], [aiUsage, usage.id]] as const) {
        expect(await withUser(b, (tx) => tx.select().from(table))).toEqual([]);
        expect(await withUser(b, (tx) => tx.update(table).set({ userId: b }).where(eq(table.id, id)).returning())).toEqual([]);
        expect(await withUser(b, (tx) => tx.delete(table).where(eq(table.id, id)).returning())).toEqual([]);
      }
      await expect(withUser(b, (tx) => tx.insert(aiUsage).values({ userId: a, model: "test", feature: "planted" }))).rejects.toThrow();
      await expect(
        withUser(b, (tx) => tx.insert(pendingImports).values({ userId: a, source: "paste", accountId: account.id, amount: 1, direction: "in", date: "2026-12-17", originalText: "planted" })),
      ).rejects.toThrow();
      expect(await withUser(a, (tx) => tx.select().from(pendingImports))).toHaveLength(1);
      expect(await withUser(a, (tx) => tx.select().from(aiUsage))).toHaveLength(1);
    } finally {
      await withUser(a, (tx) => tx.delete(aiUsage).where(eq(aiUsage.userId, a)));
      await withUser(a, (tx) => tx.delete(accounts).where(eq(accounts.id, account.id))); // cascades to its pending rows
    }
  });
});
