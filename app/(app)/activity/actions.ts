"use server";

import { and, eq, gt, ne, sql, sum } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { bills, debts, transactions } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { withUser } from "@/lib/db";
import { type EntryInput, type Saved, removeEntry, writeEntry } from "@/lib/entries";
import { balancesAfterEdit, isLinked, maxPaymentAmount, parseItems, parseMoney } from "@/lib/money";
import { deletePhoto, savePhoto } from "@/lib/photo";
import { getMoney } from "@/lib/settings";

const fields = ["type", "accountId", "toAccountId", "toName", "fromName", "categoryId", "amount", "date", "payee", "note", "setAside", "paidTo", "received"] as const;
type Field = (typeof fields)[number];

export type FormState = {
  ok?: boolean;
  errors?: Partial<Record<Field, string>>;
  values?: Record<Field, string>; // refills the form after React resets it
  saved?: Saved; // what a new entry did, for the finished screen
  notice?: string; // the entry saved but something around it did not (the photo)
};

export type { Saved };

const amount = z.string().transform((value, ctx) => {
  const centavos = parseMoney(value);
  if (!centavos) ctx.addIssue({ code: "custom", message: "Enter an amount above zero, like 1,234.56." });
  return centavos || z.NEVER;
});
const common = {
  accountId: z.uuid("Pick an account."),
  amount,
  date: z.iso.date("Pick a date."),
  payee: z.string().trim().max(60, "Keep it under 60 characters.").transform((payee) => payee || null),
  note: z.string().trim().max(200, "Keep the note under 200 characters.").transform((note) => note || null),
};
const entryInput = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["income", "expense"]), categoryId: z.uuid("Pick a category."), ...common }),
  // Goes to one of your accounts, or to someone else by name: exactly one of the two.
  z.object({
    type: z.literal("transfer"),
    toAccountId: z.union([z.literal(""), z.uuid("Pick the account it goes to.")]),
    toName: z.string().trim().max(60, "Keep the name under 60 characters."),
    // "kind:id" of a bill, debt, installment or goal, or blank.
    setAside: z.string().regex(/^((bill|debt|installment|goal):[0-9a-f-]{36})?$/, "Pick something from the list."),
    ...common,
  })
    .refine((entry) => entry.toAccountId || entry.toName, { path: ["toAccountId"], message: "Pick the account it goes to, or enter a name." })
    .refine((entry) => !(entry.toAccountId && entry.toName), { path: ["toAccountId"], message: "Pick an account or enter a name, not both." })
    .refine((entry) => entry.toAccountId !== entry.accountId, { path: ["toAccountId"], message: "Pick a different account." }),
]);

// A transfer from "Someone else…": money received, saved as income marked received, named by who sent it, with no category.
const receivedInput = z.object({
  toAccountId: z.uuid("Pick the account it goes to."),
  fromName: z.string().trim().min(1, "Enter who it is from.").max(60, "Keep the name under 60 characters."),
  amount,
  date: common.date,
  note: common.note,
});

/** Records an income, expense or transfer (to an account or to a name), or with an id edits one. An expense may carry itemName/itemAmount lists: then its amount is their sum. Refuses when it would take an account below zero. */
export async function saveEntry(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const money = await getMoney();
  const values = Object.fromEntries(fields.map((field) => [field, String(formData.get(field) ?? "")])) as Record<Field, string>;
  const id = formData.get("id") ? z.uuid().parse(formData.get("id")) : undefined;
  // Checked first: with items the posted amount is only their sum, so their message is the useful one.
  const names = formData.getAll("itemName").map(String);
  const split = names.length ? parseItems(names, formData.getAll("itemAmount").map(String)) : undefined;
  if (split && "error" in split) return { values, errors: { amount: split.error } };
  const fromSomeone = values.type === "transfer" && values.accountId === "other";
  const parsed = fromSomeone ? receivedInput.safeParse(values) : entryInput.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error as z.ZodError);
    return { values, errors: Object.fromEntries(Object.entries(fieldErrors).map(([field, messages]) => [field, (messages as string[] | undefined)?.[0]])) };
  }
  if (split && (fromSomeone || (parsed.data as z.infer<typeof entryInput>).type !== "expense")) return { values, errors: { type: "Only an expense can be split into items." } };

  // Set by Confirm on /pending: the entry made from that row.
  const rawPending = String(formData.get("pendingId") ?? "");
  const pendingId = rawPending ? z.uuid().safeParse(rawPending).data : undefined;
  if (rawPending && (!pendingId || id)) return { values, errors: { type: id ? "A pending message can't be added to an edit." : "That message no longer exists." } };

  const { setAside, ...entry }: { setAside: string } & EntryInput = fromSomeone
    ? (({ toAccountId, fromName, ...rest }) => ({ setAside: "", type: "income" as const, accountId: toAccountId, categoryId: null, payee: fromName, ...rest }))(parsed.data as z.infer<typeof receivedInput>)
    : { setAside: "", ...(parsed.data as z.infer<typeof entryInput>) };
  if (split) entry.amount = split.total;
  const { errors, saved, entryId } = await withUser(userId, (tx) => writeEntry(tx, userId, money, { id, entry, setAside, received: fromSomeone || values.received === "1", split: split, pendingId }));
  if (errors) return { values, errors };
  const photo = await savePhoto(userId, id ?? entryId!, formData);
  refresh();
  return { ok: true, saved, notice: photo.error };
}

const paymentInput = z.object({
  accountId: common.accountId,
  amount,
  date: common.date,
  paidTo: z.string().trim().max(60, "Keep the name under 60 characters.").transform((name) => name || null),
  note: common.note,
});

/** Edits the amount, date, account, who was paid and note of a bill, installment or debt payment. Progress and due dates follow the cycle and the count, never the date. */
export async function editPayment(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const money = await getMoney();
  const values = Object.fromEntries(fields.map((field) => [field, String(formData.get(field) ?? "")])) as Record<Field, string>;
  const id = z.uuid().parse(formData.get("id"));
  const parsed = paymentInput.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return { values, errors: Object.fromEntries(Object.entries(fieldErrors).map(([field, messages]) => [field, messages?.[0]])) };
  }

  const payment = parsed.data;
  const errors = await withUser(userId, async (tx): Promise<FormState["errors"]> => {
    const { accounts, entries } = await loadBalances(tx, userId, { lock: true });
    const [old] = await tx.select().from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
    if (!old || !isLinked(old)) return { amount: "This payment no longer exists." };
    // FKs skip RLS, so only an account found among the user's own rows gets saved.
    if (!accounts.some((account) => account.id === payment.accountId)) return { accountId: "Pick an account." };
    const others = async (link: ReturnType<typeof eq>) => {
      const [row] = await tx.select({ n: sum(transactions.amount).mapWith(Number) }).from(transactions).where(and(link, ne(transactions.id, id)));
      return row?.n ?? 0;
    };
    let max: number | undefined;
    if (old.billId) {
      const [bill] = await tx.select({ amount: bills.amount, open: sql<boolean>`${transactions.createdAt} > ${bills.cycleStart}` })
        .from(transactions).innerJoin(bills, eq(transactions.billId, bills.id)).where(eq(transactions.id, id));
      if (!bill) return { amount: "This bill is gone. Close and refresh." };
      // Only the open cycle's payments change amount: an edit can't finish a cycle or change one already closed.
      if (!bill.open && payment.amount !== old.amount) return { amount: "The amount is locked: this payment is in a finished cycle. Remove it and record it again." };
      if (bill.open) {
        const [row] = await tx.select({ n: sum(transactions.amount).mapWith(Number) }).from(transactions).innerJoin(bills, eq(transactions.billId, bills.id))
          .where(and(eq(bills.id, old.billId), gt(transactions.createdAt, bills.cycleStart), ne(transactions.id, id)));
        max = maxPaymentAmount(bill.amount, row?.n ?? 0, true);
      }
    } else if (old.debtId) {
      const [debt] = await tx.select({ total: debts.total, paidBefore: debts.paidBefore }).from(debts).where(eq(debts.id, old.debtId));
      if (debt) max = maxPaymentAmount(debt.total - debt.paidBefore, await others(eq(transactions.debtId, old.debtId)));
    }
    if (max !== undefined && payment.amount > max) return { amount: `Only ${money(max)} fits.` };
    // The edit can lower the old account or the new one, so both are rechecked.
    const short = balancesAfterEdit(accounts, entries, id, { ...entries.find((entry) => entry.id === id)!, ...payment });
    if (short) return { amount: `This would take ${short.name} below zero.` };
    await tx.update(transactions).set({ accountId: payment.accountId, amount: payment.amount, date: payment.date, paidTo: payment.paidTo, note: payment.note }).where(eq(transactions.id, id));
  });
  if (errors) return { values, errors };
  const photo = await savePhoto(userId, id, formData);
  refresh();
  return { ok: true, notice: photo.error };
}

/** Refuses when the money it brought in is already spent: the account would drop below zero. A bill payment that closed a cycle reopens it, and an installment payment steps its due date back. */
export async function deleteEntry(formData: FormData): Promise<{ error?: string }> {
  const userId = await getUserId();
  const money = await getMoney();
  const id = z.uuid().parse(formData.get("id"));
  const { error, photo } = await withUser(userId, (tx) => removeEntry(tx, userId, money, id));
  if (error) return { error };
  await deletePhoto(photo);
  refresh();
  return {};
}

/** Adds, replaces or removes only the entry's photo (the entry page's photo card). Never touches balances. */
export async function setEntryPhoto(formData: FormData): Promise<{ error?: string }> {
  const userId = await getUserId();
  const id = z.uuid().parse(formData.get("id"));
  const [own] = await withUser(userId, (tx) => tx.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId))));
  if (!own) return { error: "That entry doesn't exist." };
  const result = await savePhoto(userId, id, formData);
  refresh();
  return result;
}
