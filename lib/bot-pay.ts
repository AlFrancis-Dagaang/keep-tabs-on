import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { bills, botDrafts, budgetMonths, debts, goals, installments } from "@/db/schema";
import type { Paid } from "@/components/finished-screen";
import type { Context, Item } from "@/lib/bot-draft";
import { accountButtons, manageButtons, manageCard, type ManagePayload, managePayload } from "@/lib/bot-manage";
import type { Tx } from "@/lib/db";
import { removeEntry, writeEntry } from "@/lib/entries";
import { limitRow, removeAccount, restoreLimit, setLimit, writeAccount } from "@/lib/manage";
import { budgetFor, manilaMonth } from "@/lib/money";
import { payBill, payDebt, payInstallment } from "@/lib/pay";
import { loadSetAsideRows } from "@/lib/set-aside";
import { encodeId, type Markup } from "@/lib/telegram";

const maxItems = 30; // per kind; the prompt shows fewer

/**
 * The bills, debts, installments and goals the typed path can pay or fund, with what a payment would be now, and the budget limits in force this month.
 * The amounts are the cores' rules (pay.ts) in one query per kind, aliased in full as set-aside.ts does, so a bill's left this cycle is compared in SQL.
 */
export async function loadItems(tx: Tx, userId: string, month: string, categories: Context["categories"]): Promise<Pick<Context, "items" | "limits">> {
  const [billRows, debtRows, installmentRows, goalRows, setAside, limitRows] = await Promise.all([
    tx.select({ id: bills.id, name: bills.name, due: sql<number>`"bills"."amount" - coalesce((select sum(t.amount) from transactions t where t.bill_id = "bills"."id" and t.created_at > "bills"."cycle_start"), 0)`.mapWith(Number) })
      .from(bills).where(eq(bills.userId, userId)).orderBy(asc(bills.name)).limit(maxItems),
    tx.select({ id: debts.id, name: debts.name, receiving: sql<boolean>`"debts"."direction" = 'owed'`, due: sql<number>`"debts"."total" - "debts"."paid_before" - coalesce((select sum(t.amount) from transactions t where t.debt_id = "debts"."id"), 0)`.mapWith(Number) })
      .from(debts).where(eq(debts.userId, userId)).orderBy(asc(debts.name)).limit(maxItems),
    tx.select({ id: installments.id, name: installments.name, due: installments.monthlyAmount, done: sql<boolean>`"installments"."paid_before" + (select count(*) from transactions p where p.installment_id = "installments"."id") >= "installments"."months"` })
      .from(installments).where(eq(installments.userId, userId)).orderBy(asc(installments.name)).limit(maxItems),
    tx.select({ id: goals.id, name: goals.name }).from(goals).where(and(eq(goals.userId, userId), isNull(goals.doneAt))).orderBy(asc(goals.name)).limit(maxItems),
    loadSetAsideRows(tx, userId),
    tx.select({ categoryId: budgetMonths.categoryId, month: budgetMonths.month, budget: budgetMonths.budget }).from(budgetMonths).where(eq(budgetMonths.userId, userId)),
  ]);
  // The account holding most of an item's set-aside money (a part with no account is "Not assigned" and is skipped).
  const heldIn = new Map(setAside.rows.map((row) => [`${row.kind}:${row.id}`, [...row.parts].filter((part) => part.accountId).sort((a, b) => b.amount - a.amount)[0]?.accountId ?? undefined]));
  const item = (kind: Item["kind"], row: { id: string; name: string; due?: number; receiving?: boolean }): Item => ({ kind, id: row.id, name: row.name, due: row.due ?? 0, receiving: row.receiving ?? false, heldIn: heldIn.get(`${kind}:${row.id}`) });
  return {
    items: [
      ...billRows.map((row) => item("bill", row)),
      ...debtRows.filter((row) => row.due > 0).map((row) => item("debt", row)),
      ...installmentRows.filter((row) => !row.done).map((row) => item("installment", row)),
      ...goalRows.map((row) => item("goal", row)),
    ],
    limits: Object.fromEntries(budgetFor(month, categories, limitRows, []).rows.map((row) => [row.id, row.budget])),
  };
}

const paidText = ({ headline, amount, chip, figures }: Paid) => [`${headline} ${amount}`, chip, ...figures.map((figure) => `${figure.label}: ${figure.value}`)].join("\n");
const undoButton = (draftId: string): Markup => ({ inline_keyboard: [[{ text: "Undo", callback_data: `z:${encodeId(draftId)}` }]] });

type Reply = { text: string; markup?: Markup } | { send: string };

/**
 * A tap on a pay, goal, limit or account card: Cancel, Change account (and the pick) or Confirm. Confirm calls the same cores as the app's forms, so the >= 0 checks and RLS are theirs;
 * a refusal says why and leaves the card open. Confirm keeps what Undo needs in the draft.
 */
export async function manageTap(tx: Tx, userId: string, money: Context["money"], ctx: Context, draftId: string, draft: ManagePayload, action: string, picked: string | undefined): Promise<Reply> {
  const finish = (next: ManagePayload) => tx.update(botDrafts).set({ payload: next, status: "done" }).where(eq(botDrafts.id, draftId));
  const card = (p: ManagePayload) => ({ text: manageCard(p, ctx), markup: manageButtons(draftId, p) });

  if (action === "n") { await tx.update(botDrafts).set({ status: "cancelled" }).where(eq(botDrafts.id, draftId)); return { text: "Cancelled." }; }
  if (action === "e" || action === "k") return { send: "Type the change as a new message, e.g. pay Meralco 500 from GCash." };
  if (draft.kind !== "pay" && draft.kind !== "fund") {
    if (action !== "y") return card(draft);
  } else if (action === "g") {
    return { text: manageCard(draft, ctx), markup: accountButtons(draftId, ctx.accounts) };
  } else if (action === "p") {
    if (!picked || !ctx.accounts.some((account) => account.id === picked)) return card(draft);
    if (draft.kind === "fund" && picked === draft.toAccountId) return { text: "Money moves between two different accounts.", markup: manageButtons(draftId, draft) };
    const next = { ...draft, accountId: picked };
    await tx.update(botDrafts).set({ payload: next }).where(eq(botDrafts.id, draftId));
    return card(next);
  }

  if (draft.kind === "account-remove") return { send: `Type the account's name (${draft.name}) to remove it.` };
  if (draft.kind === "account-add") {
    await writeAccount(tx, userId, undefined, { ...draft.after, sender: null, icon: null });
    await finish(draft);
    return { text: `Added ${draft.after.name} with ${money(draft.after.balance)}.` };
  }
  if (draft.kind === "account-edit") {
    const current = ctx.accounts.find((account) => account.id === draft.accountId);
    if (!current) return { text: "Already handled." };
    await writeAccount(tx, userId, draft.accountId, { ...draft.after, sender: current.sender ?? null, icon: current.icon ?? null });
    await finish(draft);
    return { text: `Updated.\n${manageCard({ ...draft, before: draft.after }, ctx).split("\n")[1].replace("Before: ", "")}` };
  }
  if (draft.kind === "limit") {
    const month = manilaMonth(new Date());
    const prev = (await limitRow(tx, userId, draft.categoryId, month)) ?? null;
    if (!(await setLimit(tx, userId, draft.categoryId, draft.after, month))) return { send: "Not saved: This category is gone." };
    await finish({ ...draft, prev });
    const name = ctx.categories.find((category) => category.id === draft.categoryId)?.name ?? "?";
    return { text: draft.after === null ? `Limit removed: ${name}` : `Limit set: ${name} ${money(draft.after)}`, markup: undoButton(draftId) };
  }

  if (draft.kind === "fund") {
    const { errors, saved, entryId } = await writeEntry(tx, userId, money, { entry: { type: "transfer", accountId: draft.accountId, toAccountId: draft.toAccountId, toName: "", amount: draft.amount, date: draft.date, payee: null, note: null }, setAside: `goal:${draft.goalId}`, received: false });
    if (errors) return { send: `Not saved: ${Object.values(errors)[0]}` };
    await finish({ ...draft, entryId });
    return { text: [`Added ${money(draft.amount)} to ${ctx.items.find((item) => item.id === draft.goalId)?.name ?? "the goal"}`, ...saved!.balances.map((account) => `${account.name} now ${account.now}`)].join("\n"), markup: undoButton(draftId) };
  }
  const { errors, saved, paymentId } = await pay(tx, userId, money, draft);
  if (errors) return { send: `Not saved: ${Object.values(errors)[0]}` };
  await finish({ ...draft, entryId: paymentId });
  // A payment from a not-in-net-worth account is recorded but not spent again: it was counted when the account was funded.
  const item = ctx.items.find((candidate) => candidate.id === draft.itemId);
  const outside = ctx.accounts.find((account) => account.id === draft.accountId)?.includeInNetWorth === false && !item?.receiving;
  return { text: `${outside ? "Recorded. Not counted as spent, it was counted when set aside\n" : ""}${paidText(saved!)}`, markup: undoButton(draftId) };
}

const pay = (tx: Tx, userId: string, money: Context["money"], draft: Extract<ManagePayload, { kind: "pay" }>) => {
  const common = { accountId: draft.accountId, date: draft.date, paidTo: null, note: null };
  if (draft.itemKind === "bill") return payBill(tx, userId, money, { ...common, billId: draft.itemId, amount: draft.amount });
  if (draft.itemKind === "debt") return payDebt(tx, userId, money, { ...common, debtId: draft.itemId, amount: draft.amount });
  return payInstallment(tx, userId, money, { ...common, installmentId: draft.itemId });
};

/** Undo on a finished card: takes the payment or goal transfer back (the same remove as the app's, which reopens a bill cycle), or puts the old limit back. */
export async function undoDraft(tx: Tx, userId: string, money: Context["money"], draftId: string): Promise<Reply> {
  const [row] = await tx.select().from(botDrafts).where(and(eq(botDrafts.id, draftId), eq(botDrafts.userId, userId), eq(botDrafts.status, "done"), gt(botDrafts.createdAt, sql`now() - interval '1 day'`)));
  const parsed = managePayload.safeParse(row?.payload);
  if (!parsed.success) return { text: "Already handled." };
  const draft = parsed.data;
  if (draft.kind === "limit") {
    if (draft.prev === undefined) return { text: "Already handled." };
    await restoreLimit(tx, userId, draft.categoryId, manilaMonth(new Date()), draft.prev ?? undefined);
  } else if ((draft.kind === "pay" || draft.kind === "fund") && draft.entryId) {
    const { error } = await removeEntry(tx, userId, money, draft.entryId);
    if (error) return { send: `Not undone: ${error}` };
  } else return { text: "Already handled." };
  await tx.update(botDrafts).set({ status: "cancelled" }).where(eq(botDrafts.id, draftId));
  return { text: "Undone." };
}

/** The typed name that confirms removing an account. A refusal (entries still use it) says why and leaves the card open. */
export async function removeTyped(tx: Tx, userId: string, removing: NonNullable<Context["removing"]>): Promise<string> {
  const error = await removeAccount(tx, userId, removing.accountId);
  if (error) return `Not removed: ${error}`;
  await tx.update(botDrafts).set({ status: "done" }).where(eq(botDrafts.id, removing.draftId));
  return `Removed ${removing.name}.`;
}
