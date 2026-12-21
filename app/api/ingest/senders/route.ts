import { and, eq, isNotNull } from "drizzle-orm";
import { accounts } from "@/db/schema";
import { withUser } from "@/lib/db";
import { ingestUser } from "@/lib/ingest-auth";

/** The addresses listed as Sender on the owner's accounts, so the script never holds a copy. */
export async function GET(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;

  const rows = await withUser(userId, (tx) =>
    tx.selectDistinct({ sender: accounts.sender }).from(accounts).where(and(eq(accounts.userId, userId), isNotNull(accounts.sender))),
  );
  const senders = [...new Set(rows.map((r) => r.sender!.trim().toLowerCase()).filter(Boolean))];
  return Response.json({ senders });
}
