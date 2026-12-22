import { ingestUser } from "@/lib/ingest-auth";
import { telegram } from "@/lib/telegram";
import { sendNightly } from "@/lib/telegram-bot";

/** The script's nightly call, after its scan. A failed Telegram call is logged, not thrown, so the script is never told to retry. */
export async function POST(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;
  const chatId = Number(process.env.TELEGRAM_OWNER_ID); // a private chat has the owner's id
  if (!process.env.TELEGRAM_BOT_TOKEN || !Number.isSafeInteger(chatId)) return Response.json({ status: "unavailable" }, { status: 503 });

  try {
    await sendNightly(userId, chatId, telegram);
  } catch (error) {
    console.error("nightly notify failed", error instanceof Error ? error.message : error);
  }
  return Response.json({ status: "ok" });
}
