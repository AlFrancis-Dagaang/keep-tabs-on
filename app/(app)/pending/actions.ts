"use server";

import { APICallError } from "ai";
import { refresh } from "next/cache";
import { z } from "zod";
import { aiUsage, pendingImports } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { extractMessage, MODEL } from "@/lib/extract";
import { claimPending, referenceSaved, requestScan as saveScanRequest } from "@/lib/pending";
import { ownAccountId } from "@/lib/set-aside";

export type FormState = {
  ok?: boolean;
  notice?: string; // said once after a save
  errors?: { accountId?: string; text?: string; form?: string };
  values?: { accountId: string; text: string }; // refills the form after React resets it
};

const input = z.object({
  accountId: z.uuid("Pick an account."),
  text: z.string().trim().min(1, "Paste a message.").max(4000, "That message is too long. Paste only the email text."),
});

/** Reads a pasted message and, when it is a payment, adds a pending row. It touches no entry, so no balance or figure changes. */
export async function pasteMessage(_: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  const values = { accountId: String(formData.get("accountId") ?? ""), text: String(formData.get("text") ?? "") };
  const parsed = input.safeParse(values);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return { values, errors: { accountId: fieldErrors.accountId?.[0], text: fieldErrors.text?.[0] } };
  }
  const { accountId, text } = parsed.data;

  const owned = await withUser(userId, (tx) => ownAccountId(tx, userId, accountId));
  if (!owned) return { values, errors: { accountId: "Pick an account." } };

  // The model call runs with no transaction open: it takes seconds and would hold a connection.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  let result;
  try {
    result = await extractMessage(text, today);
  } catch (error) {
    const status = APICallError.isInstance(error) ? error.statusCode : undefined;
    console.error("Message extraction failed:", status ?? (error instanceof Error ? error.name : "unknown")); // never the body: it echoes the message
    return { values, errors: { form: status === 402 ? "AI budget reached for this month." : "Couldn't read that message right now. Try again." } };
  }

  let duplicate = false;
  await withUser(userId, async (tx) => {
    await tx.insert(aiUsage).values({ userId, model: MODEL, feature: "import-extract", inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, generationId: result.usage.generationId });
    // shortcut: a check then an insert, so two pastes at the same instant could both pass; one user, so add a partial unique index if it ever matters.
    if (result.ok && result.reference && (await referenceSaved(tx, userId, owned, result.reference))) duplicate = true;
    else if (result.ok) {
      await tx.insert(pendingImports).values({ userId, source: "paste", accountId: owned, amount: result.amount, direction: result.direction, date: result.date, reference: result.reference, summaryTitle: result.title, summaryDetail: result.detail, originalText: text });
    }
  });
  if (duplicate) return { values, errors: { form: "Already saved." } };
  if (!result.ok) {
    return { values, errors: { form: result.reason === "not-a-payment" ? "That does not look like a payment message." : "Couldn't find an amount and direction in that message." } };
  }
  refresh();
  return { ok: true, notice: result.dateGuessed ? "No date found, used today." : undefined };
}

/** Drops a pending row. Refuses a row that was already confirmed or skipped (a second click or tab). */
export async function skipPending(id: string): Promise<{ ok: true } | { error: string }> {
  const userId = await getUserId();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { error: "That message no longer exists." };
  const skipped = await withUser(userId, (tx) => claimPending(tx, userId, parsed.data, "skipped"));
  if (!skipped) return { error: "That message was already confirmed or skipped." };
  refresh();
  return { ok: true };
}

/** Leaves a request for the Gmail script, which checks every 15 minutes. It reads and changes nothing else. */
export async function requestScan(): Promise<{ ok: true }> {
  const userId = await getUserId();
  await withUser(userId, (tx) => saveScanRequest(tx, userId));
  refresh();
  return { ok: true };
}
