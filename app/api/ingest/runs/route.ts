import { z } from "zod";
import { ingestRuns } from "@/db/schema";
import { withUser } from "@/lib/db";
import { ingestUser } from "@/lib/ingest-auth";

const count = z.number().int().min(0).max(1_000_000);
const body = z.object({
  kind: z.enum(["nightly", "backfill"]),
  new: count,
  already: count,
  failed: count,
  read: count,
  total: count.optional(),
  error: z.string().max(500).optional(), // the script's own text, never an email's
});

/** The script's end-of-run report: the Pending page reads the newest row. */
export async function POST(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ status: "invalid" }, { status: 400 });
  const { kind, new: newCount, already, failed, read, total, error } = parsed.data;

  await withUser(userId, (tx) => tx.insert(ingestRuns).values({ userId, kind, newCount, alreadyCount: already, failedCount: failed, readCount: read, total, error }));
  return Response.json({ status: "ok" });
}
