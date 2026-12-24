"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import type { Paid } from "@/components/finished-screen";
import { bills } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { savePhoto } from "@/lib/photo";
import { parseMoney } from "@/lib/money";
import { paidThisCycle, payBill as pay } from "@/lib/pay";
import { ownAccountId } from "@/lib/set-aside";
import { getMoney } from "@/lib/settings";

const billFields = ["id", "name", "amount", "setAsideBefore", "setAsideBeforeAccountId", "nextDueDate", "repeat", "note"] as const;
const payFields = ["billId", "accountId", "amount", "date", "paidTo", "note"] as const;
type Field = (typeof billFields)[number] | (typeof payFields)[number];

export type FormState = {
  ok?: boolean;
  completed?: boolean; // the payment finished the cycle, so the bar flashes
  errors?: Partial<Record<Field, string>>;
  values?: Partial<Record<Field, string>>; // refills the form after React resets it
  saved?: Paid; // what a payment did, for the finished screen
};

const amount = z.string().transform((value, ctx) => {
  const centavos = parseMoney(value);
  if (!centavos) ctx.addIssue({ code: "custom", message: "Enter an amount above zero, like 1,234.56." });
  return centavos || z.NEVER;
});
const billInput = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  name: z.string().trim().min(1, "Give the bill a name.").max(60, "Keep the name under 60 characters."),
  amount,
  setAsideBeforeAccountId: z.string(),
  setAsideBefore: z.string().transform((value, ctx) => {
    const centavos = value.trim() ? parseMoney(value) : 0;
    if (centavos === null) ctx.addIssue({ code: "custom", message: "Enter an amount like 1,234.56, or leave it blank." });
    return centavos ?? z.NEVER;
  }),
  nextDueDate: z.iso.date("Pick the next due date."),
  repeat: z.enum(["weekly", "biweekly", "monthly", "quarterly", "yearly"], "Pick how often it repeats."),
  note: z.string().trim().max(200, "Keep the note under 200 characters.").transform((note) => note || null),
});
const payInput = z.object({ billId: z.uuid(), accountId: z.uuid("Pick an account."), amount, date: z.iso.date("Pick a date."), paidTo: z.string().trim().max(60, "Keep the name under 60 characters.").transform((name) => name || null), note: z.string().trim().max(200, "Keep the note under 200 characters.").transform((note) => note || null) });

function read<F extends Field>(formData: FormData, fields: readonly F[]) {
  return Object.fromEntries(fields.map((field) => [field, String(formData.get(field) ?? "")])) as Record<F, string>;
}

function fieldErrors(error: z.ZodError): FormState["errors"] {
  return Object.fromEntries(Object.entries(z.flattenError(error).fieldErrors).map(([field, messages]) => [field, (messages as string[])?.[0]]));
}

/** Creates a bill, or edits one. The picked date's day becomes the day monthly rolls land on. */
export async function saveBill(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const money = await getMoney();
  const values = read(formData, billFields);
  const parsed = billInput.safeParse(values);
  if (!parsed.success) return { values, errors: fieldErrors(parsed.error) };

  const { id, ...bill } = parsed.data;
  const row = { ...bill, dueDay: Number(bill.nextDueDate.slice(8)) };
  const errors = await withUser(userId, async (tx): Promise<FormState["errors"]> => {
    const saved = { ...row, setAsideBeforeAccountId: await ownAccountId(tx, userId, row.setAsideBeforeAccountId) };
    if (!id) {
      await tx.insert(bills).values({ userId, ...saved });
      return;
    }
    const own = and(eq(bills.id, id), eq(bills.userId, userId));
    const [current] = await tx.select({ id: bills.id, setAsideBefore: bills.setAsideBefore }).from(bills).where(own).for("update");
    if (!current) return { name: "This bill is gone. Close and refresh." };
    // Lowering the amount below what's paid would finish the cycle without a payment to roll it.
    const paid = await paidThisCycle(tx, current.id);
    if (row.amount <= paid) return { amount: `Already paid ${money(paid)} this cycle. Enter more than that.` };
    // Restamped only when the amount changes, so an edit after a roll can't revive an old one.
    await tx.update(bills).set({ ...saved, ...(row.setAsideBefore !== current.setAsideBefore && { setAsideBeforeAt: sql`now()` }) }).where(own);
  });
  if (errors) return { values, errors };
  refresh();
  return { ok: true };
}

/** Its payments stay in Activity as plain expenses. */
export async function deleteBill(formData: FormData) {
  const userId = await getUserId();
  const id = z.uuid().parse(formData.get("id"));
  await withUser(userId, (tx) => tx.delete(bills).where(and(eq(bills.id, id), eq(bills.userId, userId))));
  refresh();
}

/** Saves an expense linked to the bill. Paying the rest of the cycle rolls the due date in the same transaction. */
export async function payBill(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const money = await getMoney();
  const values = read(formData, payFields);
  const parsed = payInput.safeParse(values);
  if (!parsed.success) return { values, errors: fieldErrors(parsed.error) };

  const { paymentId, ...result } = await withUser(userId, (tx) => pay(tx, userId, money, parsed.data));
  if (!result.ok) return { values, ...result };
  // The payment is saved; a failed photo must not undo it, so its error rides on the finished screen.
  const { error } = await savePhoto(userId, paymentId!, formData);
  if (error) result.saved!.figures.at(-1)!.sub = error;
  refresh();
  return result;
}
