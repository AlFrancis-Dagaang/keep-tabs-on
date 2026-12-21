import { and, eq } from "drizzle-orm";
import { pendingImports } from "@/db/schema";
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
