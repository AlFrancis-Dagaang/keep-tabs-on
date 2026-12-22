import { z } from "zod";
import { ingestRuns } from "@/db/schema";
import { withUser } from "@/lib/db";
import { ingestUser } from "@/lib/ingest-auth";
import { sendMessage } from "@/lib/telegram";
import { runText } from "@/lib/telegram-bot";

const count = z.number().int().min(0).max(1_000_000);
const body = z.object({
  kind: z.enum(["nightly", "backfill"]),
  new: count,
  already: count,
  failed: count,
  read: count,
  total: count.optional(),
  error: z.string().max(500).optional(), // the script's own text, never an email's
  requested: z.boolean().optional(), // started by Scan now or /scan, so the counts go to Telegram
});

/** The script's end-of-run report: the Pending page reads the newest row. */
export async function POST(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ status: "invalid" }, { status: 400 });
  const { kind, new: newCount, already, failed, read, total, error, requested } = parsed.data;

  await withUser(userId, (tx) => tx.insert(ingestRuns).values({ userId, kind, newCount, alreadyCount: already, failedCount: failed, readCount: read, total, error }));
  const text = runText({ newCount, alreadyCount: already, failedCount: failed, error, requested });
  const chatId = Number(process.env.TELEGRAM_OWNER_ID);
  if (text && process.env.TELEGRAM_BOT_TOKEN && Number.isSafeInteger(chatId)) {
    await sendMessage(chatId, text).catch((e) => console.error("scan message failed", e instanceof Error ? e.message : e));
  }
  return Response.json({ status: "ok" });
}
