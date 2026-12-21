import type { LanguageModel } from "ai";
import { and, eq } from "drizzle-orm";
import { accounts, aiUsage, pendingImports } from "@/db/schema";
import { withUser } from "@/lib/db";
import { extractMessage, MODEL } from "@/lib/extract";
import { referenceSaved } from "@/lib/pending";

export type Email = { id: string; from: string; receivedAt: string; text: string };
export type IngestStatus = "saved" | "already-saved" | "not-a-payment" | "unreadable" | "no-account" | "shared-sender" | "duplicate-reference";

/** The address in "Name <addr@x.com>", or the whole string, lowercased: how accounts.sender is stored. */
const address = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

/**
 * Reads one Gmail message into a pending row, like pasteMessage but for the account whose Sender is the From address.
 * A saved Gmail id returns before the model is called, so a run that stopped halfway can run again. A thrown Gateway error is the caller's.
 */
export async function ingestEmail(userId: string, email: Email, deps: { model?: LanguageModel } = {}): Promise<IngestStatus> {
  const sender = address(email.from);
  const { matches, saved } = await withUser(userId, async (tx) => ({
    // sender is stored as typed, so compare lowercased
    matches: (await tx.select({ id: accounts.id, sender: accounts.sender }).from(accounts).where(eq(accounts.userId, userId))).filter((a) => a.sender?.trim().toLowerCase() === sender),
    saved: (await tx.select({ id: pendingImports.id }).from(pendingImports).where(and(eq(pendingImports.userId, userId), eq(pendingImports.externalId, email.id))).limit(1)).length > 0,
  }));
  if (matches.length === 0) return "no-account";
  if (matches.length > 1) return "shared-sender";
  if (saved) return "already-saved";
  const accountId = matches[0].id;

  const text = email.text.slice(0, 4000); // the table caps original_text at 4000; the payment details are near the top
  const receivedOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(email.receivedAt));
  // The model call runs with no transaction open: it takes seconds and would hold a connection.
  const result = await extractMessage(text, receivedOn, deps);

  let status: IngestStatus = result.ok ? "saved" : result.reason;
  await withUser(userId, async (tx) => {
    await tx.insert(aiUsage).values({ userId, model: MODEL, feature: "import-extract", inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, generationId: result.usage.generationId });
    if (!result.ok) return;
    if (result.reference && (await referenceSaved(tx, userId, accountId, result.reference))) return void (status = "duplicate-reference");
    // On conflict covers two runs reading the same id at once: one row, the loser reports already-saved.
    const inserted = await tx.insert(pendingImports).values({ userId, source: "gmail", externalId: email.id, accountId, amount: result.amount, direction: result.direction, date: result.date, reference: result.reference, summaryTitle: result.title, summaryDetail: result.detail, originalText: text })
      .onConflictDoNothing().returning({ id: pendingImports.id });
    if (inserted.length === 0) status = "already-saved";
  });
  return status;
}
