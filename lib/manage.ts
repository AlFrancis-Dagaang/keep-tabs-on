import { and, eq, or } from "drizzle-orm";
import { accounts, budgetMonths, categories, transactions } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import type { Tx } from "@/lib/db";
import { startingForBalance } from "@/lib/money";

/** This month's own limit row: its budget (null = removed), or undefined when none was set this month. */
export async function limitRow(tx: Tx, userId: string, categoryId: string, month: string): Promise<{ budget: number | null } | undefined> {
  const [row] = await tx.select({ budget: budgetMonths.budget }).from(budgetMonths)
    .where(and(eq(budgetMonths.userId, userId), eq(budgetMonths.categoryId, categoryId), eq(budgetMonths.month, month)));
  return row;
}

/** Sets this month's limit, or removes it when null. Earlier months keep the limit they had. False when the category is not one of the user's spending categories. The body of the Budget page's saveLimit, shared with the bot. */
export async function setLimit(tx: Tx, userId: string, categoryId: string, budget: number | null, month: string): Promise<boolean> {
  // FKs skip RLS, so only a spending category found among the user's own rows gets a limit.
  const [category] = await tx.select({ id: categories.id }).from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId), eq(categories.kind, "spending")));
  if (!category) return false;
  await tx.insert(budgetMonths).values({ userId, categoryId, month, budget })
    .onConflictDoUpdate({ target: [budgetMonths.userId, budgetMonths.categoryId, budgetMonths.month], set: { budget } });
  return true;
}

/** Puts this month's row back as `limitRow` found it: its old budget, or no row at all. */
export async function restoreLimit(tx: Tx, userId: string, categoryId: string, month: string, before: { budget: number | null } | undefined): Promise<void> {
  if (before) await setLimit(tx, userId, categoryId, before.budget, month);
  else await tx.delete(budgetMonths).where(and(eq(budgetMonths.userId, userId), eq(budgetMonths.categoryId, categoryId), eq(budgetMonths.month, month)));
}

export type AccountFields = { name: string; sender: string | null; balance: number; includeInNetWorth: boolean; icon: string | null };

/** Adds an account, or with `id` renames it and sets its balance. The body of the Accounts page's saveAccount, shared with the bot. */
export async function writeAccount(tx: Tx, userId: string, id: string | undefined, { name, sender, balance, includeInNetWorth, icon }: AccountFields): Promise<void> {
  if (!id) {
    await tx.insert(accounts).values({ userId, name, startingBalance: balance, includeInNetWorth, icon, sender });
    return;
  }
  const { accounts: rows, entries } = await loadBalances(tx, userId, { lock: true });
  const account = rows.find((row) => row.id === id);
  if (account) {
    await tx.update(accounts).set({ name, sender, startingBalance: startingForBalance(account, entries, balance), includeInNetWorth, icon })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  }
}

/** Refuses while entries use the account: deleting them too would change the other accounts' balances. Returns the refusal, or undefined when removed. */
export async function removeAccount(tx: Tx, userId: string, id: string): Promise<string | undefined> {
  const [used] = await tx.select({ id: transactions.id }).from(transactions)
    .where(and(eq(transactions.userId, userId), or(eq(transactions.accountId, id), eq(transactions.toAccountId, id)))).limit(1);
  if (used) return "Remove its entries in Activity first.";
  await tx.delete(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
}
