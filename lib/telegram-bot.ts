import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { accounts, categories, pendingImports, settings, telegramUpdates } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import { type Tx, withUser } from "@/lib/db";
import { removeEntry, writeEntry } from "@/lib/entries";
import { type Currency, findLookAlike, formatDate, formatMoney, manilaMonth, netWorth, netWorthCheck, outsideNetWorth, weekRange, weekTotals } from "@/lib/money";
import { claimPending, confirmedRowOf, loadNearEntries, pendingNote, requestScan, summaryLine, unconfirmPending } from "@/lib/pending";
import { loadSetAsideRows, totalsByAccount } from "@/lib/set-aside";
import { type Bot, decodeId, encodeId, type Markup } from "@/lib/telegram";

const update = z.object({
  update_id: z.number().int(),
  message: z.object({ text: z.string().optional(), from: z.object({ id: z.number() }).optional(), chat: z.object({ id: z.number() }) }).optional(),
  callback_query: z.object({
    id: z.string(),
    data: z.string().optional(),
    from: z.object({ id: z.number() }),
    message: z.object({ message_id: z.number(), text: z.string().optional(), chat: z.object({ id: z.number() }) }).optional(),
  }).optional(),
});

const maxCards = 10; // each pending row is one message; the rest wait in the app
const maxCategories = 12; // 3 per line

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

async function moneyFor(tx: Tx, userId: string) {
  const [row] = await tx.select({ currency: settings.currency }).from(settings).where(eq(settings.userId, userId));
  return (centavos: number) => formatMoney(centavos, (row?.currency ?? "PHP") as Currency);
}

const categoryButtons = (rowId: string, list: { id: string; name: string }[]): Markup => ({
  inline_keyboard: [
    ...Array.from({ length: Math.ceil(list.length / 3) }, (_, line) => list.slice(line * 3, line * 3 + 3).map((category) => ({ text: category.name, callback_data: `c:${encodeId(rowId)}:${encodeId(category.id)}` }))),
    [{ text: "Skip", callback_data: `s:${encodeId(rowId)}` }],
  ],
});

/** The pending rows as one message each: category buttons, or Same, skip and Import anyway for a look-alike. Returns how many rows are waiting. */
export async function sendPending(userId: string, chatId: number, bot: Bot): Promise<number> {
  const { waiting, cards } = await withUser(userId, async (tx) => {
    const money = await moneyFor(tx, userId);
    const rows = await tx
      .select({ id: pendingImports.id, accountId: pendingImports.accountId, date: pendingImports.date, amount: pendingImports.amount, direction: pendingImports.direction, reference: pendingImports.reference, summaryTitle: pendingImports.summaryTitle, summaryDetail: pendingImports.summaryDetail, text: pendingImports.originalText, account: accounts.name })
      .from(pendingImports).innerJoin(accounts, eq(pendingImports.accountId, accounts.id))
      .where(and(eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")))
      .orderBy(desc(pendingImports.createdAt));
    const shown = rows.slice(0, maxCards);
    const near = await loadNearEntries(tx, userId, shown);
    const list = await tx.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name));
    return {
      waiting: rows.length,
      cards: shown.map((row) => {
        const lookAlike = findLookAlike(row, near);
        const text = [
          `${row.account} · ${row.direction === "in" ? "+" : "−"}${money(row.amount)} · ${formatDate(row.date)}`,
          row.summaryTitle ?? summaryLine(row.text),
          [row.summaryDetail, row.reference && `ref ${row.reference}`].filter(Boolean).join(" · "),
          lookAlike && `Looks like ${lookAlike.label} on ${formatDate(lookAlike.date)}`,
        ].filter(Boolean).join("\n");
        const markup: Markup = lookAlike
          ? { inline_keyboard: [[{ text: "Same, skip", callback_data: `s:${encodeId(row.id)}` }, { text: "Import anyway", callback_data: `a:${encodeId(row.id)}` }]] }
          : categoryButtons(row.id, list.filter((category) => category.kind === (row.direction === "in" ? "income" : "spending")).slice(0, maxCategories));
        return { text, markup };
      }),
    };
  });
  for (const card of cards) await bot.send(chatId, card.text, card.markup);
  if (waiting > cards.length) await bot.send(chatId, `${waiting - cards.length} more waiting. Open Pending in the app.`);
  return waiting;
}

/** The script's nightly call: the pending cards, then a line when this month's net worth check (T-46) is off. Says nothing when both are quiet. */
export async function sendNightly(userId: string, chatId: number, bot: Bot, now = new Date()): Promise<void> {
  await sendPending(userId, chatId, bot);
  const line = await withUser(userId, async (tx) => {
    const { accounts, entries } = await loadBalances(tx, userId);
    const { off } = netWorthCheck(manilaMonth(now), accounts, entries, outsideNetWorth(accounts));
    return off === 0 ? undefined : `Net worth is off by ${(await moneyFor(tx, userId))(Math.abs(off))} this month`;
  });
  if (line) await bot.send(chatId, line);
}

/** What a finished scan tells me: the counts when I asked for it, and the error whenever there was one. Nothing for a clean nightly run. */
export function runText(run: { newCount: number; alreadyCount: number; failedCount: number; error?: string; requested?: boolean }): string | undefined {
  const counts = `${run.newCount} new, ${run.alreadyCount} already saved${run.failedCount > 0 ? `, ${run.failedCount} failed` : ""}`;
  if (run.error) return `Scan failed: ${run.error}${run.requested ? `\n${counts}` : ""}`;
  return run.requested ? counts : undefined;
}

/** This week (Monday to Sunday, Manila): income, spent and what is left of the income. */
export async function weekText(tx: Tx, userId: string, today: string, money: (centavos: number) => string): Promise<string> {
  const { accounts, entries } = await loadBalances(tx, userId);
  const { from, to } = weekRange(today);
  const { income, spent } = weekTotals(from, to, entries, outsideNetWorth(accounts));
  return [`This week, ${formatDate(from)} to ${formatDate(to)}`, `Income: ${money(income)}`, `Spent: ${money(spent)}`, `Left: ${signed(income - spent, money)}`].join("\n");
}

const callbackData = /^([csau]):([\w-]{22})(?::([\w-]{22}))?$/;

/** A tap on a button of a pending card: save, skip, Import anyway (shows the categories) or Undo. */
async function handleCallback(userId: string, data: string, chatId: number, messageId: number, text: string, bot: Bot) {
  const [, action, first, second] = callbackData.exec(data) ?? [];
  const id = first && decodeId(first);
  if (!id) return;
  const done = (reply: string) => bot.edit(chatId, messageId, reply);

  if (action === "s") {
    const skipped = await withUser(userId, (tx) => claimPending(tx, userId, id, "skipped"));
    return done(skipped ? "Skipped." : "Already handled.");
  }
  if (action === "a") {
    const kind = await withUser(userId, async (tx) => (await tx.select({ direction: pendingImports.direction }).from(pendingImports).where(and(eq(pendingImports.id, id), eq(pendingImports.userId, userId), eq(pendingImports.status, "pending"))))[0]?.direction);
    if (!kind) return done("Already handled.");
    const list = await withUser(userId, (tx) => tx.select({ id: categories.id, name: categories.name }).from(categories).where(and(eq(categories.userId, userId), eq(categories.kind, kind === "in" ? "income" : "spending"))).orderBy(asc(categories.name)));
    return bot.edit(chatId, messageId, text, categoryButtons(id, list.slice(0, maxCategories)));
  }
  if (action === "u") {
    const result = await withUser(userId, async (tx) => {
      const rowId = await confirmedRowOf(tx, userId, id);
      if (!rowId) return "Already handled.";
      const { error } = await removeEntry(tx, userId, await moneyFor(tx, userId), id);
      if (error) return error;
      await unconfirmPending(tx, userId, rowId);
    });
    return result === undefined ? done("Undone. It is back in Pending.") : result === "Already handled." ? done(result) : bot.send(chatId, `Not undone: ${result}`);
  }

  const categoryId = second && decodeId(second);
  if (!categoryId) return;
  const result = await withUser(userId, async (tx) => {
    const [row] = await tx.select().from(pendingImports).where(and(eq(pendingImports.id, id), eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")));
    if (!row) return { why: "Already handled." };
    const money = await moneyFor(tx, userId);
    // The same write as Confirm in the app: refuses below zero, and a refusal leaves the row pending.
    const { errors, saved, entryId } = await writeEntry(tx, userId, money, {
      entry: { type: row.direction === "in" ? "income" : "expense", categoryId, accountId: row.accountId, amount: row.amount, date: row.date, payee: null, note: pendingNote(row) || null },
      setAside: "", received: false, pendingId: id,
    });
    return errors ? { why: Object.values(errors)[0] } : { saved: saved!, entryId: entryId! };
  });
  if ("why" in result) return result.why === "Already handled." ? done(result.why) : bot.send(chatId, `Not saved: ${result.why}`);
  const { saved } = result;
  return bot.edit(chatId, messageId, [`Saved ${saved.amount}${saved.category ? ` · ${saved.category}` : ""}`, saved.chip, ...saved.balances.map((account) => `${account.name} now ${account.now}`)].join("\n"),
    { inline_keyboard: [[{ text: "Undo", callback_data: `u:${encodeId(result.entryId)}` }]] });
}

/**
 * One Telegram update. Order is the safety: a sender who is not the owner is stopped before anything is read or written; the update id is
 * saved before the answer, so a repeat delivery gets no second reply.
 */
export async function handleUpdate(userId: string, ownerId: number, body: unknown, bot: Bot): Promise<"ignored" | "stranger" | "repeat" | "replied"> {
  const parsed = update.safeParse(body);
  const message = parsed.success ? parsed.data.message : undefined;
  const tap = parsed.success ? parsed.data.callback_query : undefined;
  if (!parsed.success || !(message || tap)) return "ignored";
  if ((message?.from?.id ?? tap?.from.id) !== ownerId) return "stranger";

  const fresh = await withUser(userId, async (tx) => (await tx.insert(telegramUpdates).values({ updateId: parsed.data.update_id, userId }).onConflictDoNothing().returning({ id: telegramUpdates.updateId })).length > 0);
  if (!fresh) return "repeat";
  if (tap) {
    await bot.answer(tap.id).catch(() => undefined); // only stops the spinner
    if (tap.data && tap.message) {
      // A tap that fails says why in the chat; otherwise the spinner stops and nothing shows.
      await handleCallback(userId, tap.data, tap.message.chat.id, tap.message.message_id, tap.message.text ?? "", bot).catch(async (error) => {
        console.error("telegram tap failed", error instanceof Error ? error.message : error);
        await bot.send(tap.message!.chat.id, `That tap failed: ${error instanceof Error ? error.message : "unknown error"}`).catch(() => undefined);
      });
    }
    return "replied";
  }
  if (!message?.text) return "ignored";

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const text = message.text.trim().toLowerCase();
  if (text === "pending") {
    if ((await sendPending(userId, message.chat.id, bot)) === 0) await bot.send(message.chat.id, "Nothing pending.");
    return "replied";
  }
  const reply = await withUser(userId, async (tx) => {
    const money = await moneyFor(tx, userId);
    if (text === "accounts") return accountsText(tx, userId, money);
    if (text === "this week") return weekText(tx, userId, today, money);
    if (text === "/scan") {
      await requestScan(tx, userId);
      return "Scan requested. The script picks it up within 15 minutes, and I will message you the counts.";
    }
    return "Use the buttons below: Accounts, Pending or This week.";
  });
  await bot.send(message.chat.id, reply);
  return "replied";
}
