import { handleUpdate } from "@/lib/telegram-bot";
import { sendMessage, telegramAuth } from "@/lib/telegram";

/** Telegram's webhook. Answers 200 to anything that passes the secret, so Telegram does not retry; a failed reply is logged, not thrown. */
export async function POST(request: Request) {
  const auth = telegramAuth(request);
  if (auth instanceof Response) return auth;

  try {
    await handleUpdate(auth.userId, auth.ownerId, await request.json().catch(() => null), sendMessage);
  } catch (error) {
    console.error("telegram update failed", error instanceof Error ? error.message : error);
  }
  return Response.json({ ok: true });
}
