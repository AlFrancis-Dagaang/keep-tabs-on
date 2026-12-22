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

export type Markup = { inline_keyboard: { text: string; callback_data: string }[][] };

/** The three Telegram calls the bot makes; tests pass fakes. */
export type Bot = {
  send: (chatId: number, text: string, markup?: Markup) => Promise<void>;
  edit: (chatId: number, messageId: number, text: string, markup?: Markup) => Promise<void>;
  answer: (callbackId: string) => Promise<void>;
};

async function call(method: string, body: object): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Telegram ${method} answered ${response.status}`);
}

/** One message to a chat, with the inline buttons given or else the menu keyboard. Throws when Telegram refuses it. */
export const sendMessage: Bot["send"] = (chatId, text, markup) => call("sendMessage", { chat_id: chatId, text: text.slice(0, 4096), reply_markup: markup ?? menuKeyboard });

/** Replaces a message's text and buttons; no markup removes the buttons. */
export const editMessage: Bot["edit"] = (chatId, messageId, text, markup) => call("editMessageText", { chat_id: chatId, message_id: messageId, text: text.slice(0, 4096), reply_markup: markup });

/** Stops the spinner on a tapped button. */
export const answerCallback: Bot["answer"] = (callbackId) => call("answerCallbackQuery", { callback_query_id: callbackId });

export const telegram: Bot = { send: sendMessage, edit: editMessage, answer: answerCallback };

/** A UUID as 22 characters, so two of them fit in Telegram's 64-byte callback_data. */
export const encodeId = (id: string) => Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url");

/** The UUID behind an encodeId value, or undefined when it is not one. */
export function decodeId(code: string): string | undefined {
  const hex = Buffer.from(code, "base64url").toString("hex");
  return code.length === 22 && hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : undefined;
}
