import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { pendingImports, settings, telegramUpdates } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import { type Tx, withUser } from "@/lib/db";
import { type Currency, formatDate, formatMoney, netWorth, outsideNetWorth, weekRange, weekTotals } from "@/lib/money";
import { loadSetAsideRows, totalsByAccount } from "@/lib/set-aside";

const update = z.object({
  update_id: z.number().int(),
  message: z.object({ text: z.string().optional(), from: z.object({ id: z.number() }).optional(), chat: z.object({ id: z.number() }) }).optional(),
});

export type Send = (chatId: number, text: string) => Promise<void>;

const maxAccounts = 30; // Telegram refuses a reply over 4096 characters

/** A signed amount: a negative one reads "−₱1,200.00". */
const signed = (centavos: number, money: (centavos: number) => string) => (centavos < 0 ? `−${money(-centavos)}` : money(centavos));

/** Accounts, net worth and set aside, with Free to use on an account that holds set-aside money, as the Accounts page shows them. */
export async function accountsText(tx: Tx, userId: string, money: (centavos: number) => string): Promise<string> {
  const { accounts } = await loadBalances(tx, userId);
  const setAside = totalsByAccount((await loadSetAsideRows(tx, userId)).rows);
  const lines = accounts.slice(0, maxAccounts).map((account) => {
    const parked = setAside.get(account.id);
    return `${account.name}: ${money(account.balance)}${parked ? ` (set aside ${money(parked)} · free to use ${money(account.balance - parked)})` : ""}${account.includeInNetWorth ? "" : " (not in net worth)"}`;
  });
  const parkedTotal = [...setAside.values()].reduce((sum, amount) => sum + amount, 0);
  return [...lines, "", `Net worth: ${money(netWorth(accounts))}`, `Set aside: ${money(parkedTotal)}`].join("\n");
}

export async function pendingText(tx: Tx, userId: string): Promise<string> {
  const waiting = (await tx.select({ id: pendingImports.id }).from(pendingImports).where(and(eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")))).length;
  return waiting === 0 ? "Nothing pending." : `${waiting} waiting to be confirmed. Open Pending in the app to confirm them.`;
}

/** This week (Monday to Sunday, Manila): income, spent and what is left of the income. */
export async function weekText(tx: Tx, userId: string, today: string, money: (centavos: number) => string): Promise<string> {
  const { accounts, entries } = await loadBalances(tx, userId);
  const { from, to } = weekRange(today);
  const { income, spent } = weekTotals(from, to, entries, outsideNetWorth(accounts));
  return [`This week, ${formatDate(from)} to ${formatDate(to)}`, `Income: ${money(income)}`, `Spent: ${money(spent)}`, `Left: ${signed(income - spent, money)}`].join("\n");
}

/**
 * One Telegram update. Order is the safety: a sender who is not the owner is stopped before anything is read or written; the update id is
 * saved before the answer, so a repeat delivery gets no second reply.
 */
export async function handleUpdate(userId: string, ownerId: number, body: unknown, send: Send): Promise<"ignored" | "stranger" | "repeat" | "replied"> {
  const parsed = update.safeParse(body);
  const message = parsed.success ? parsed.data.message : undefined;
  if (!parsed.success || !message) return "ignored";
  if (message.from?.id !== ownerId) return "stranger";

  const fresh = await withUser(userId, async (tx) => (await tx.insert(telegramUpdates).values({ updateId: parsed.data.update_id, userId }).onConflictDoNothing().returning({ id: telegramUpdates.updateId })).length > 0);
  if (!fresh) return "repeat";
  if (!message.text) return "ignored";

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const text = message.text.trim().toLowerCase();
  const reply = await withUser(userId, async (tx) => {
    const [row] = await tx.select({ currency: settings.currency }).from(settings).where(eq(settings.userId, userId));
    const money = (centavos: number) => formatMoney(centavos, (row?.currency ?? "PHP") as Currency);
    if (text === "accounts") return accountsText(tx, userId, money);
    if (text === "pending") return pendingText(tx, userId);
    if (text === "this week") return weekText(tx, userId, today, money);
    return "Use the buttons below: Accounts, Pending or This week.";
  });
  await send(message.chat.id, reply);
  return "replied";
}
