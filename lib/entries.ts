import { and, count, eq, gt, sql } from "drizzle-orm";
import { bills, categories, debts, goals, installments, pendingImports, transactionItems, transactions } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import type { Tx } from "@/lib/db";
import { balancesAfterEdit, formatDate, installmentDueAfterRemove, isLinked, previousDueDate } from "@/lib/money";
import { claimPending } from "@/lib/pending";

/** Strings already formatted: the finished screen only shows them. `date` stays YYYY-MM-DD for the "View in Activity" link. */
export type Saved = { accountId: string; headline: string; amount: string; chip: string; date: string; balances: { name: string; now: string }[]; category?: string };

export type EntryErrors = Partial<Record<"type" | "accountId" | "toAccountId" | "categoryId" | "amount" | "setAside", string>>;

type Common = { accountId: string; amount: number; date: string; payee: string | null; note: string | null };
export type EntryInput =
  | (Common & { type: "income" | "expense"; categoryId: string | null }) // null only for income received from someone
  | (Common & { type: "transfer"; toAccountId: string; toName: string });

/**
 * The write behind saveEntry and the Telegram bot: a new entry, or with `id` an edit. `setAside` is "kind:id" or "". `pendingId` is the row a Confirm came from.
 * Refuses when it would take an account below zero. Returns what the finished screen shows; the caller owns the transaction, the photo and the page refresh.
 */
export async function writeEntry(
  tx: Tx,
  userId: string,
  money: (centavos: number) => string,
  { id, entry, setAside, received, split, pendingId }: { id?: string; entry: EntryInput; setAside: string; received: boolean; split?: { items: { name: string; amount: number }[] }; pendingId?: string },
): Promise<{ errors?: EntryErrors; saved?: Saved; entryId?: string }> {
  let saved: Saved | undefined;
  let entryId = id;
  let categoryName: string | undefined;
  const errors = await (async (): Promise<EntryErrors | undefined> => {
    const { accounts, entries, balance } = await loadBalances(tx, userId, { lock: true });
    if (id) {
      const [old] = await tx.select({ billId: transactions.billId, debtId: transactions.debtId, installmentId: transactions.installmentId })
        .from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
      if (!old) return { type: "This entry no longer exists." };
      if (isLinked(old)) return { type: "Entries made by a bill, debt or installment can't be edited." };
    }
    // FKs skip RLS, so only ids found among the user's own rows get saved.
    const from = accounts.find((account) => account.id === entry.accountId);
    if (!from) return { accountId: "Pick an account." };
    if (entry.type === "transfer") {
      if (entry.toAccountId && !accounts.some((account) => account.id === entry.toAccountId)) return { toAccountId: "Pick the account it goes to." };
    } else if (entry.categoryId === null) {
      // Money received from someone has no category; anything else needs one.
      if (entry.type === "expense" || !received) return { categoryId: "Pick a category." };
    } else {
      const [category] = await tx.select({ kind: categories.kind, name: categories.name }).from(categories)
        .where(and(eq(categories.id, entry.categoryId), eq(categories.userId, userId)));
      if (category?.kind !== (entry.type === "income" ? "income" : "spending")) return { categoryId: "Pick a category." };
      categoryName = category.name;
    }
    const [kind, itemId] = setAside.split(":");
    const table = { bill: bills, debt: debts, installment: installments, goal: goals }[kind as "bill"];
    if (table) {
      const [item] = await tx.select({ id: table.id }).from(table).where(and(eq(table.id, itemId), eq(table.userId, userId)));
      if (!item) return { setAside: "Pick something from the list." };
    }
    const link = {
      setAsideBillId: kind === "bill" ? itemId : null,
      setAsideDebtId: kind === "debt" ? itemId : null,
      setAsideInstallmentId: kind === "installment" ? itemId : null,
      setAsideGoalId: kind === "goal" ? itemId : null,
    };
    const row = entry.type === "transfer"
      ? { ...entry, ...link, received: false, categoryId: null, toAccountId: entry.toAccountId || null, toName: entry.toName || null }
      : { ...entry, received: entry.type === "income" && received, toAccountId: null, toName: null, setAsideBillId: null, setAsideDebtId: null, setAsideInstallmentId: null, setAsideGoalId: null };
    if (id) {
      // An edit can lower the old account, the new one or a transfer's target, so every account is rechecked.
      const short = balancesAfterEdit(accounts, entries, id, row);
      if (short) return { amount: `This would take ${short.name} below zero.` };
      await tx.update(transactions).set(row).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
      await tx.delete(transactionItems).where(eq(transactionItems.transactionId, id));
    } else {
      if (entry.type !== "income" && balance(from.id)! < entry.amount) {
        return { amount: `Only ${money(balance(from.id)!)} in ${from.name}.` };
      }
      // Last check before the insert: a refusal above must leave the row pending, since returning commits what was written.
      if (pendingId && !(await claimPending(tx, userId, pendingId, "confirmed"))) return { type: "That message was already confirmed or skipped." };
      [{ id: entryId }] = await tx.insert(transactions).values({ userId, ...row }).returning({ id: transactions.id });
      if (pendingId) await tx.update(pendingImports).set({ entryId }).where(eq(pendingImports.id, pendingId));
      const to = entry.type === "transfer" ? accounts.find((account) => account.id === entry.toAccountId) : undefined;
      const sign = { income: "+", expense: "−", transfer: "" }[entry.type];
      saved = {
        accountId: from.id,
        headline: entry.type === "transfer" ? "Moved" : "Added",
        amount: `${sign}${money(entry.amount)}`,
        chip: `${from.name}${to ? ` → ${to.name}` : entry.type === "transfer" ? ` → ${entry.toName}` : ""} · ${formatDate(entry.date)}`,
        date: entry.date,
        balances: [
          { name: from.name, now: money(balance(from.id)! + (entry.type === "income" ? entry.amount : -entry.amount)) },
          ...(to ? [{ name: to.name, now: money(balance(to.id)! + entry.amount) }] : []),
        ],
        category: categoryName,
      };
    }
    if (split) await tx.insert(transactionItems).values(split.items.map((item, position) => ({ userId, transactionId: entryId!, ...item, position })));
  })();
  return { errors, saved, entryId };
}

/**
 * The remove behind deleteEntry and the bot's Undo. Returns the refusal text, or the photo to delete once the transaction commits.
 * Refuses when the money it brought in is already spent: the account would drop below zero. A bill payment that closed a cycle reopens it, and an installment payment steps its due date back.
 */
export async function removeEntry(tx: Tx, userId: string, money: (centavos: number) => string, id: string): Promise<{ error?: string; photo: string | null }> {
  const own = and(eq(transactions.id, id), eq(transactions.userId, userId));
  const { accounts, balance } = await loadBalances(tx, userId, { lock: true });
  const [entry] = await tx.select().from(transactions).where(own);
  if (!entry) return { photo: null };
  const credited = entry.type === "income" ? entry.accountId : entry.type === "transfer" ? entry.toAccountId : null;
  if (credited && balance(credited)! < entry.amount) {
    const account = accounts.find((row) => row.id === credited)!;
    return { error: `${account.name} has only ${money(account.balance)} left, so this can't be undone.`, photo: entry.photo };
  }
  if (entry.billId) {
    const [bill] = await tx.select().from(bills).where(eq(bills.id, entry.billId)).for("update");
    // The payment that closed a cycle has the same created_at as the bill's cycle_start (one transaction's now()), compared in SQL.
    const [closing] = await tx.select({ id: transactions.id }).from(transactions).innerJoin(bills, eq(transactions.billId, bills.id))
      .where(and(eq(transactions.id, id), eq(transactions.createdAt, bills.cycleStart)));
    if (bill && closing) {
      if (!entry.rolledCycleStart) return { error: "This payment closed a cycle before undo was tracked, so it can't be removed.", photo: entry.photo };
      const [next] = await tx.select({ n: count() }).from(transactions).innerJoin(bills, eq(transactions.billId, bills.id))
        .where(and(eq(bills.id, bill.id), gt(transactions.createdAt, bills.cycleStart)));
      if (next.n) return { error: "The next cycle already has payments. Remove those first.", photo: entry.photo };
      await tx.update(bills).set({
        nextDueDate: previousDueDate(bill.nextDueDate, bill.repeat, bill.dueDay),
        cycleStart: sql`(select rolled_cycle_start from transactions where id = ${id})`,
      }).where(eq(bills.id, bill.id));
    }
  }
  if (entry.installmentId) {
    const [installment] = await tx.select().from(installments).where(eq(installments.id, entry.installmentId)).for("update");
    if (installment) {
      const [paid] = await tx.select({ n: count() }).from(transactions).where(eq(transactions.installmentId, installment.id));
      await tx.update(installments)
        .set({ nextDueDate: installmentDueAfterRemove(installment.nextDueDate, installment.dueDay, installment.paidBefore + paid.n, installment.months) })
        .where(eq(installments.id, installment.id));
    }
  }
  await tx.delete(transactions).where(own);
  return { photo: entry.photo };
}
