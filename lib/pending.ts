import { and, between, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { pendingImports, settings, transactions } from "@/db/schema";
import type { Tx } from "@/lib/db";

/** Moves a pending row to confirmed or skipped. One atomic update, so a double click or a second tab gets false, not a second entry. */
export async function claimPending(tx: Tx, userId: string, id: string, status: "confirmed" | "skipped", entryId?: string): Promise<boolean> {
  const claimed = await tx.update(pendingImports).set({ status, entryId })
    .where(and(eq(pendingImports.id, id), eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")))
    .returning({ id: pendingImports.id });
  return claimed.length > 0;
}

/** True when this account already has a row with that reference, whatever its status (skipped counts). */
export async function referenceSaved(tx: Tx, userId: string, accountId: string, reference: string): Promise<boolean> {
  const found = await tx.select({ id: pendingImports.id }).from(pendingImports)
    .where(and(eq(pendingImports.userId, userId), eq(pendingImports.accountId, accountId), eq(pendingImports.reference, reference))).limit(1);
  return found.length > 0;
}

/** The Note a Confirm starts with: title, detail and `ref N`, whichever exist, at most 200 characters. */
export function pendingNote(row: { summaryTitle: string | null; summaryDetail: string | null; reference: string | null }): string {
  return [row.summaryTitle, row.summaryDetail, row.reference && `ref ${row.reference}`].filter(Boolean).join(" · ").slice(0, 200);
}

/** The list's fallback for a row with no summary: the first 120 characters, whitespace collapsed. */
export function summaryLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 120 ? `${flat.slice(0, 120).trim()}…` : flat;
}

/** Leaves a Scan now request for the Gmail script. Pressing again while one waits keeps the first. */
export async function requestScan(tx: Tx, userId: string): Promise<void> {
  await tx.update(settings).set({ scanRequestedAt: new Date() }).where(and(eq(settings.userId, userId), isNull(settings.scanRequestedAt)));
}

/** The script's claim: clears the request and says whether there was one. One atomic update, so two checks at once start one scan. */
export async function claimScan(tx: Tx, userId: string): Promise<boolean> {
  const claimed = await tx.update(settings).set({ scanRequestedAt: null })
    .where(and(eq(settings.userId, userId), isNotNull(settings.scanRequestedAt)))
    .returning({ userId: settings.userId });
  return claimed.length > 0;
}

/** The confirmed row an entry was made from, if any. Look it up before the entry is removed: that clears the row's entry_id. */
export async function confirmedRowOf(tx: Tx, userId: string, entryId: string): Promise<string | undefined> {
  const [row] = await tx.select({ id: pendingImports.id }).from(pendingImports)
    .where(and(eq(pendingImports.userId, userId), eq(pendingImports.entryId, entryId), eq(pendingImports.status, "confirmed")));
  return row?.id;
}

/** Puts a confirmed row back to pending after its entry was removed (the bot's Undo). */
export async function unconfirmPending(tx: Tx, userId: string, id: string): Promise<void> {
  await tx.update(pendingImports).set({ status: "pending", entryId: null }).where(and(eq(pendingImports.id, id), eq(pendingImports.userId, userId)));
}

const dayMs = 86_400_000;

/** Entries a pending row could be a copy of: its amount, within a day of any row (findLookAlike narrows it per row). */
export async function loadNearEntries(tx: Tx, userId: string, rows: { amount: number; date: string }[]) {
  if (rows.length === 0) return [];
  const dates = rows.map((row) => Date.parse(`${row.date}T00:00:00Z`));
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return tx
    .select({ type: transactions.type, amount: transactions.amount, date: transactions.date, accountId: transactions.accountId, toAccountId: transactions.toAccountId, payee: transactions.payee })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), inArray(transactions.amount, rows.map((row) => row.amount)), between(transactions.date, day(Math.min(...dates) - dayMs), day(Math.max(...dates) + dayMs))));
}
