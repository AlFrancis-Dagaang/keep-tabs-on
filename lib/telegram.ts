import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The owner when the request carries Telegram's secret header, else the 401 or 503 Response to return. Fails closed when any of the four env values is unset. */
export function telegramAuth(request: Request): { userId: string; ownerId: number } | Response {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const userId = process.env.INGEST_USER_ID;
  const ownerId = Number(process.env.TELEGRAM_OWNER_ID);
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN || !userId || !Number.isSafeInteger(ownerId)) return Response.json({ status: "unavailable" }, { status: 503 });
  // Hashing first gives both sides the same length, as timingSafeEqual needs.
  const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!timingSafeEqual(digest(given), digest(secret))) return Response.json({ status: "unauthorized" }, { status: 401 });
  return { userId, ownerId };
}

/** The keyboard that stays under the chat; pressing a button sends its label as a message. */
export const menuKeyboard = { keyboard: [[{ text: "Accounts" }, { text: "Pending" }, { text: "This week" }]], resize_keyboard: true, is_persistent: true };

/** One message to a chat, with the menu keyboard. Throws when Telegram refuses it. */
export async function sendMessage(chatId: number, text: string): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4096), reply_markup: menuKeyboard }),
  });
  if (!response.ok) throw new Error(`Telegram sendMessage answered ${response.status}`);
}
