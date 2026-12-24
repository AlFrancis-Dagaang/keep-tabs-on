"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { setLimit } from "@/lib/manage";
import { manilaMonth, parseMoney } from "@/lib/money";

export type FormState = {
  ok?: boolean;
  errors?: { budget?: string };
  values?: { budget: string }; // refills the form after React resets it
};

const limitInput = z.object({
  categoryId: z.uuid(),
  budget: z.string().transform((value, ctx) => {
    if (!value.trim()) return null;
    const centavos = parseMoney(value);
    if (!centavos) ctx.addIssue({ code: "custom", message: "Enter an amount above zero, like 5,000, or leave it blank." });
    return centavos || z.NEVER;
  }),
});

/** Sets this month's limit, or removes it when blank. Earlier months keep the limit they had. */
export async function saveLimit(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const values = { budget: String(formData.get("budget") ?? "") };
  const parsed = limitInput.safeParse({ categoryId: formData.get("categoryId"), ...values });
  if (!parsed.success) return { values, errors: { budget: z.flattenError(parsed.error).fieldErrors.budget?.[0] ?? "Close and refresh." } };

  const { categoryId, budget } = parsed.data;
  const month = manilaMonth(new Date());
  const missing = !(await withUser(userId, (tx) => setLimit(tx, userId, categoryId, budget, month)));
  if (missing) return { values, errors: { budget: "This category is gone. Close and refresh." } };
  refresh();
  return { ok: true };
}
