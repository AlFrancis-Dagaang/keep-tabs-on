"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import type { Paid } from "@/components/finished-screen";
import { installments } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { savePhoto } from "@/lib/photo";
import { parseMoney } from "@/lib/money";
import { payInstallment as pay, recordedPayments } from "@/lib/pay";
import { ownAccountId } from "@/lib/set-aside";
import { getMoney } from "@/lib/settings";

const fields = ["id", "name", "monthlyAmount", "months", "paidBefore", "setAsideBefore", "setAsideBeforeAccountId", "nextDueDate", "note"] as const;
const payFields = ["installmentId", "accountId", "date", "paidTo", "note"] as const;
type Field = (typeof fields)[number] | (typeof payFields)[number];

export type FormState = {
  ok?: boolean;
  errors?: Partial<Record<Field, string>>;
  values?: Partial<Record<Field, string>>; // refills the form after React resets it
  saved?: Paid; // what a payment did, for the finished screen
};

const whole = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : NaN);
const installmentInput = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  name: z.string().trim().min(1, "Give the installment a name.").max(60, "Keep the name under 60 characters."),
  monthlyAmount: z.string().transform((value, ctx) => {
    const centavos = parseMoney(value);
    if (!centavos) ctx.addIssue({ code: "custom", message: "Enter an amount above zero, like 1,234.56." });
    return centavos || z.NEVER;
  }),
  months: z.string().transform(whole).pipe(z.number("Enter 1 to 120 months.").min(1, "Enter 1 to 120 months.").max(120, "Enter 1 to 120 months.")),
  paidBefore: z.string().transform((value) => (value.trim() ? whole(value) : 0)).pipe(z.number("Enter a whole number of months, or leave it blank.")),
  setAsideBeforeAccountId: z.string(),
  setAsideBefore: z.string().transform((value, ctx) => {
    const centavos = value.trim() ? parseMoney(value) : 0;
    if (centavos === null) ctx.addIssue({ code: "custom", message: "Enter an amount like 1,234.56, or leave it blank." });
    return centavos ?? z.NEVER;
  }),
  nextDueDate: z.iso.date("Pick the next due date."),
  note: z.string().trim().max(200, "Keep the note under 200 characters.").transform((note) => note || null),
}).refine((installment) => installment.paidBefore < installment.months, { path: ["paidBefore"], message: "Must be fewer than the months, or it's already finished." });
const payInput = z.object({ installmentId: z.uuid(), accountId: z.uuid("Pick an account."), date: z.iso.date("Pick a date."), paidTo: z.string().trim().max(60, "Keep the name under 60 characters.").transform((name) => name || null), note: z.string().trim().max(200, "Keep the note under 200 characters.").transform((note) => note || null) });

function read<F extends Field>(formData: FormData, names: readonly F[]) {
  return Object.fromEntries(names.map((name) => [name, String(formData.get(name) ?? "")])) as Record<F, string>;
}

function fieldErrors(error: z.ZodError): FormState["errors"] {
  return Object.fromEntries(Object.entries(z.flattenError(error).fieldErrors).map(([field, messages]) => [field, (messages as string[])?.[0]]));
}

/** Creates an installment, or edits one. The picked date's day becomes the day monthly rolls land on. */
export async function saveInstallment(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const values = read(formData, fields);
  const parsed = installmentInput.safeParse(values);
  if (!parsed.success) return { values, errors: fieldErrors(parsed.error) };

  const { id, ...installment } = parsed.data;
  const row = { ...installment, dueDay: Number(installment.nextDueDate.slice(8)) };
  const errors = await withUser(userId, async (tx): Promise<FormState["errors"]> => {
    const saved = { ...row, setAsideBeforeAccountId: await ownAccountId(tx, userId, row.setAsideBeforeAccountId) };
    if (!id) {
      await tx.insert(installments).values({ userId, ...saved });
      return;
    }
    const own = and(eq(installments.id, id), eq(installments.userId, userId));
    const [current] = await tx.select({ id: installments.id, setAsideBefore: installments.setAsideBefore }).from(installments).where(own).for("update");
    if (!current) return { name: "This installment is gone. Close and refresh." };
    const paid = row.paidBefore + (await recordedPayments(tx, current.id));
    if (paid >= row.months) return { months: `Already paid ${paid} months. Enter more than that.` };
    // Restamped only when the amount changes, so an edit after a payment can't revive an old one.
    await tx.update(installments).set({ ...saved, ...(row.setAsideBefore !== current.setAsideBefore && { setAsideBeforeAt: sql`now()` }) }).where(own);
  });
  if (errors) return { values, errors };
  refresh();
  return { ok: true };
}

/** Its payments stay in Activity as plain expenses. */
export async function deleteInstallment(formData: FormData) {
  const userId = await getUserId();
  const id = z.uuid().parse(formData.get("id"));
  await withUser(userId, (tx) => tx.delete(installments).where(and(eq(installments.id, id), eq(installments.userId, userId))));
  refresh();
}

/** Saves one month's expense from the account picked and rolls the due date, unless it was the last payment. */
export async function payInstallment(_: FormState, formData: FormData): Promise<FormState> {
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
