import type { LanguageModel } from "ai";
import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { accounts, aiUsage, botDrafts, categories, pendingImports, settings, telegramUpdates, transactions } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import { analysisCalls, analyze, loadSummary, maxSummary, numbersOk, feature as analysisFeature } from "@/lib/bot-analysis";
import { costText } from "@/lib/bot-cost";
import { type Context, cardText, type Fields, needsCategory, oneLine, type Payload, payload, resolveIntent, savedText } from "@/lib/bot-draft";
import { helpText } from "@/lib/bot-help";
import { callsToday, dailyCalls, feature, maxReply, promptContext, readIntent } from "@/lib/bot-intent";
import { accountButtons, manageActions, manageButtons, manageCard, type ManagePayload, managePayload, resolveManage } from "@/lib/bot-manage";
import { loadItems, manageTap, removeTyped, undoDraft } from "@/lib/bot-pay";
import { type Tx, withUser } from "@/lib/db";
import { type EntryInput, removeEntry, writeEntry } from "@/lib/entries";
import { MODEL } from "@/lib/extract";
import { type Currency, findLookAlike, formatDate, formatMoney, manilaMonth, monthRange, netWorth, netWorthCheck, outsideNetWorth, weekRange, weekTotals } from "@/lib/money";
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

/** One button per category, 3 to a line; `pick` and `drop` are the callback letters (a pending card saves or skips, a typed card picks or cancels). */
const categoryButtons = (rowId: string, list: { id: string; name: string }[], pick = "c", drop: [string, string] = ["s", "Skip"]): Markup => ({
  inline_keyboard: [
    ...Array.from({ length: Math.ceil(list.length / 3) }, (_, line) => list.slice(line * 3, line * 3 + 3).map((category) => ({ text: category.name, callback_data: `${pick}:${encodeId(rowId)}:${encodeId(category.id)}` }))),
    [{ text: drop[1], callback_data: `${drop[0]}:${encodeId(rowId)}` }],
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

const callbackData = /^([csauyngpekz]):([\w-]{22})(?::([\w-]{22}))?$/;

/** Accounts, categories, pending rows and recent entries as the typed path and the cards name them. Entries the app would not edit (linked, split, set aside, with a photo) are left out. */
async function loadContext(tx: Tx, userId: string, money: Context["money"], today: string): Promise<Context> {
  const { accounts: accountRows } = await loadBalances(tx, userId);
  const categoryRows = await tx.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name));
  const pendingRows = await tx.select({ id: pendingImports.id, accountId: pendingImports.accountId, amount: pendingImports.amount, direction: pendingImports.direction, date: pendingImports.date, title: pendingImports.summaryTitle, text: pendingImports.originalText, detail: pendingImports.summaryDetail, reference: pendingImports.reference })
    .from(pendingImports).where(and(eq(pendingImports.userId, userId), eq(pendingImports.status, "pending"))).orderBy(desc(pendingImports.createdAt)).limit(maxCards);
  const recent = await tx.select({ id: transactions.id, type: transactions.type, accountId: transactions.accountId, toAccountId: transactions.toAccountId, categoryId: transactions.categoryId, amount: transactions.amount, date: transactions.date, payee: transactions.payee, note: transactions.note, received: transactions.received })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), isNull(transactions.billId), isNull(transactions.debtId), isNull(transactions.installmentId), isNull(transactions.setAsideBillId), isNull(transactions.setAsideDebtId), isNull(transactions.setAsideGoalId), isNull(transactions.setAsideInstallmentId), isNull(transactions.photo),
      sql`not exists (select 1 from transaction_items i where i.transaction_id = ${transactions.id})`))
    .orderBy(desc(transactions.createdAt)).limit(15);
  const [last] = await tx.select({ accountId: transactions.accountId }).from(transactions).where(eq(transactions.userId, userId)).orderBy(desc(transactions.createdAt)).limit(1);
  const [draft] = await tx.select({ id: botDrafts.id, payload: botDrafts.payload }).from(botDrafts)
    .where(and(eq(botDrafts.userId, userId), eq(botDrafts.status, "open"), gt(botDrafts.createdAt, sql`now() - interval '1 day'`))).orderBy(desc(botDrafts.createdAt)).limit(1);
  const open = payload.safeParse(draft?.payload);
  const managed = managePayload.safeParse(draft?.payload);
  return {
    today, money, accounts: accountRows, categories: categoryRows, lastAccountId: last?.accountId, open: open.success ? open.data : undefined,
    ...(await loadItems(tx, userId, manilaMonth(new Date()), categoryRows)),
    removing: managed.success && managed.data.kind === "account-remove" ? { draftId: draft.id, accountId: managed.data.accountId, name: managed.data.name } : undefined,
    pending: pendingRows.map((row) => ({ id: row.id, accountId: row.accountId, amount: row.amount, direction: row.direction, date: row.date, note: pendingNote({ summaryTitle: row.title, summaryDetail: row.detail, reference: row.reference }), label: row.title ?? summaryLine(row.text) })),
    entries: recent,
  };
}

const draftButtons = (draftId: string, p: Payload, ctx: Context): Markup => {
  const id = encodeId(draftId);
  if (needsCategory(p)) {
    const kind = p.kind !== "remove" && p.after.type === "income" ? "income" : "spending";
    return categoryButtons(draftId, ctx.categories.filter((category) => category.kind === kind).slice(0, maxCategories), "k", ["n", "Cancel"]);
  }
  return { inline_keyboard: p.kind === "remove"
    ? [[{ text: "Remove", callback_data: `y:${id}` }, { text: "Cancel", callback_data: `n:${id}` }]]
    : [[{ text: "Confirm", callback_data: `y:${id}` }, { text: "Change account", callback_data: `g:${id}` }], [{ text: "Edit", callback_data: `e:${id}` }, { text: "Cancel", callback_data: `n:${id}` }]] };
};

const isManage = (draft: Payload | ManagePayload): draft is ManagePayload => manageActions.includes(draft.kind);
const cardOf = (draftId: string, draft: Payload | ManagePayload, ctx: Context) => isManage(draft) ? { text: manageCard(draft, ctx), markup: manageButtons(draftId, draft) } : { text: cardText(draft, ctx), markup: draftButtons(draftId, draft, ctx) };

/** A tap on a typed-path card: Confirm, Cancel, Change account (and the pick), Edit (a hint) or a category pick. */
async function handleDraft(userId: string, action: string, draftId: string, second: string | undefined, chatId: number, messageId: number, bot: Bot) {
  const picked = second && decodeId(second);
  const result = await withUser(userId, async (tx): Promise<{ text: string; markup?: Markup } | { send: string }> => {
    const [row] = await tx.select().from(botDrafts).where(and(eq(botDrafts.id, draftId), eq(botDrafts.userId, userId), eq(botDrafts.status, "open"), gt(botDrafts.createdAt, sql`now() - interval '1 day'`)));
    const managed = managePayload.safeParse(row?.payload);
    const parsed = payload.safeParse(row?.payload);
    if (!managed.success && !parsed.success) return { text: "Already handled." };
    const money = await moneyFor(tx, userId);
    const ctx = await loadContext(tx, userId, money, "");
    if (managed.success) return manageTap(tx, userId, money, ctx, draftId, managed.data, action, typeof picked === "string" ? picked : undefined);
    const draft = parsed.data!;
    const setStatus = (status: "done" | "cancelled") => tx.update(botDrafts).set({ status }).where(eq(botDrafts.id, draftId));
    const card = async (next: Payload) => {
      await tx.update(botDrafts).set({ payload: next }).where(eq(botDrafts.id, draftId));
      return { text: cardText(next, ctx), markup: draftButtons(draftId, next, ctx) };
    };

    if (action === "n") { await setStatus("cancelled"); return { text: "Cancelled." }; }
    if (action === "e") return { send: "Type the change, e.g. make it 450 or put it under Transport." };
    if (action === "g") return { text: cardText(draft, ctx), markup: accountButtons(draftId, ctx.accounts) };
    if (action === "p" || action === "k") {
      if (draft.kind === "remove") return { text: "Already handled." };
      const kind = draft.after.type === "income" ? "income" : "spending";
      const valid = action === "p" ? ctx.accounts.some((account) => account.id === picked) : ctx.categories.some((category) => category.id === picked && category.kind === kind && draft.after.type !== "transfer");
      if (!picked || !valid) return { text: cardText(draft, ctx), markup: draftButtons(draftId, draft, ctx) };
      const next: Payload = { ...draft, after: { ...draft.after, ...(action === "p" ? { accountId: picked } : { categoryId: picked }) } };
      if (next.after.type === "transfer" && next.after.accountId === next.after.toAccountId) return { text: "A transfer needs two different accounts.", markup: draftButtons(draftId, draft, ctx) };
      return card(next);
    }

    // Confirm: the same writes as the app, so the >= 0 check is one code path. A refusal leaves the card open.
    if (draft.kind === "remove") {
      const { error } = await removeEntry(tx, userId, money, draft.entryId);
      if (error) return { send: `Not saved: ${error}` };
      await setStatus("done");
      return { text: "Removed." };
    }
    const after: Fields = draft.after;
    if (after.type !== "transfer" && !after.categoryId) return { send: "Not saved: Pick a category." };
    const common = { accountId: after.accountId, amount: after.amount, date: after.date, payee: after.payee, note: after.note };
    const entry: EntryInput = after.type === "transfer" ? { ...common, type: "transfer", toAccountId: after.toAccountId!, toName: "" } : { ...common, type: after.type, categoryId: after.categoryId! };
    const { errors, saved, entryId } = await writeEntry(tx, userId, money, { id: draft.kind === "edit" ? draft.entryId : undefined, entry, setAside: "", received: after.received, pendingId: draft.kind === "pending" ? draft.pendingId : undefined });
    if (errors) return { send: `Not saved: ${Object.values(errors)[0]}` };
    await setStatus("done");
    return { text: saved ? savedText(saved) : `Updated.\n${oneLine(after, ctx)}`, markup: draft.kind === "pending" && entryId ? { inline_keyboard: [[{ text: "Undo", callback_data: `u:${encodeId(entryId)}` }]] } : undefined };
  });
  return "send" in result ? bot.send(chatId, result.send) : bot.edit(chatId, messageId, result.text, result.markup);
}

/** The answer to a typed question: this week, this month or today, from the same rules as the This week button, optionally for one category. */
async function askText(tx: Tx, userId: string, ask: Extract<ReturnType<typeof resolveIntent>, { ask: unknown }>["ask"], today: string, money: (centavos: number) => string) {
  const { accounts: accountRows, entries } = await loadBalances(tx, userId);
  const { from, to } = ask.period === "today" ? { from: today, to: today } : ask.period === "week" ? weekRange(today) : monthRange(manilaMonth(new Date(`${today}T00:00:00Z`)));
  const { income, spent } = weekTotals(from, to, ask.category ? entries.filter((entry) => entry.categoryId === ask.category!.id) : entries, outsideNetWorth(accountRows));
  const when = ask.period === "today" ? "today" : `${ask.period === "week" ? "this week" : "this month"}, ${formatDate(from)} to ${formatDate(to)}`;
  return `${ask.measure === "income" ? "Income" : "Spent"}${ask.category ? ` on ${ask.category.name}` : ""} ${when}: ${money(ask.measure === "income" ? income : spent)}`;
}

/** A typed message: the model reads it into an intent, code resolves it, and the reply is a card (nothing saved), an answer or a question back. At most dailyCalls reach the model a day. */
async function typed(userId: string, chatId: number, raw: string, today: string, bot: Bot, deps: { model?: LanguageModel }) {
  const say = (text: string, markup?: Markup) => bot.send(chatId, text.slice(0, maxReply), markup);
  const start = await withUser(userId, async (tx) => {
    if ((await callsToday(tx, userId)) >= dailyCalls) return undefined;
    const money = await moneyFor(tx, userId);
    return await loadContext(tx, userId, money, today);
  });
  if (!start) return say(`Daily limit reached: ${dailyCalls} typed messages. Use the buttons or the app; it resets at midnight.`);
  // The name of the account on an open removal card confirms it. Code checks it, so no model call is spent.
  if (start.removing && raw.trim().toLowerCase() === start.removing.name.toLowerCase()) return say(await withUser(userId, (tx) => removeTyped(tx, userId, start.removing!)));
  let read;
  try {
    read = await readIntent(raw, promptContext(start), deps); // no transaction open while the model answers
  } catch (error) {
    console.error("telegram typed message failed", error instanceof Error ? error.message : error);
    return say("I couldn't read that just now. Use the buttons or the app.");
  }
  const resolved = read.intent ? (manageActions.includes(read.intent.action) ? resolveManage(read.intent, start) : resolveIntent(read.intent, start)) : { reply: 'I didn\'t get that. Try "ate 500 mcdo".' };
  const out = await withUser(userId, async (tx) => {
    await tx.insert(aiUsage).values({ userId, model: MODEL, feature, inputTokens: read.usage.inputTokens, outputTokens: read.usage.outputTokens, generationId: read.usage.generationId });
    if ("reply" in resolved) return { text: resolved.reply };
    if ("ask" in resolved) return { text: await askText(tx, userId, resolved.ask, today, start.money) };
    if ("analyze" in resolved) return { analyze: true as const };
    const [{ id }] = await tx.insert(botDrafts).values({ userId, kind: resolved.draft.kind, payload: resolved.draft }).returning({ id: botDrafts.id });
    return cardOf(id, resolved.draft, start);
  });
  if ("analyze" in out) return bot.send(chatId, await analysis(userId, today, start.money, deps));
  return say(out.text, "markup" in out ? out.markup : undefined);
}

/** "Why am I overspending?": the model explains a short summary built from the app's own figures (no entries). A reply that quotes a number the summary lacks is replaced by the summary. At most analysisCalls a day. */
async function analysis(userId: string, today: string, money: Context["money"], deps: { model?: LanguageModel }): Promise<string> {
  const summary = await withUser(userId, async (tx) => ((await callsToday(tx, userId, analysisFeature)) >= analysisCalls ? undefined : loadSummary(tx, userId, today, money)));
  if (summary === undefined) return `Daily limit reached: ${analysisCalls} analyses. It resets at midnight.`;
  let read;
  try {
    read = await analyze(summary, deps); // no transaction open while the model answers
  } catch (error) {
    console.error("telegram analysis failed", error instanceof Error ? error.message : error);
    return "I couldn't analyse that just now. Try again in a minute.";
  }
  await withUser(userId, (tx) => tx.insert(aiUsage).values({ userId, model: MODEL, feature: analysisFeature, inputTokens: read.usage.inputTokens, outputTokens: read.usage.outputTokens, generationId: read.usage.generationId }));
  if (!read.text) return "I couldn't analyse that just now. Try again in a minute.";
  return numbersOk(read.text, summary) ? read.text.slice(0, maxReply) : summary.slice(0, maxSummary);
}

/** A tap on a button of a pending card: save, skip, Import anyway (shows the categories) or Undo. */
async function handleCallback(userId: string, data: string, chatId: number, messageId: number, text: string, bot: Bot) {
  const [, action, first, second] = callbackData.exec(data) ?? [];
  const id = first && decodeId(first);
  if (!id) return;
  const done = (reply: string) => bot.edit(chatId, messageId, reply);

  if (action === "z") {
    const undone = await withUser(userId, async (tx) => undoDraft(tx, userId, await moneyFor(tx, userId), id));
    return "send" in undone ? bot.send(chatId, undone.send) : bot.edit(chatId, messageId, undone.text);
  }
  if ("yngpek".includes(action)) return handleDraft(userId, action, id, second, chatId, messageId, bot);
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
  return bot.edit(chatId, messageId, savedText(saved),
    { inline_keyboard: [[{ text: "Undo", callback_data: `u:${encodeId(result.entryId)}` }]] });
}

/**
 * One Telegram update. Order is the safety: a sender who is not the owner is stopped before anything is read or written; the update id is
 * saved before the answer, so a repeat delivery gets no second reply.
 */
export async function handleUpdate(userId: string, ownerId: number, body: unknown, bot: Bot, deps: { model?: LanguageModel } = {}): Promise<"ignored" | "stranger" | "repeat" | "replied"> {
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
  if (!["pending", "accounts", "this week", "/scan", "/cost", "/help", "help", "/start"].includes(text)) {
    await typed(userId, message.chat.id, message.text.trim(), today, bot, deps).catch(async (error) => {
      console.error("telegram typed message failed", error instanceof Error ? error.message : error);
      await bot.send(message.chat.id, `That failed: ${error instanceof Error ? error.message : "unknown error"}`).catch(() => undefined);
    });
    return "replied";
  }
  if (text === "/help" || text === "help" || text === "/start") {
    await bot.send(message.chat.id, helpText);
    return "replied";
  }
  if (text === "pending") {
    if ((await sendPending(userId, message.chat.id, bot)) === 0) await bot.send(message.chat.id, "Nothing pending.");
    return "replied";
  }
  const reply = await withUser(userId, async (tx) => {
    const money = await moneyFor(tx, userId);
    if (text === "accounts") return accountsText(tx, userId, money);
    if (text === "this week") return weekText(tx, userId, today, money);
    if (text === "/cost") return costText(tx, userId);
    await requestScan(tx, userId);
    return "Scan requested. The script picks it up within 15 minutes, and I will message you the counts.";
  });
  await bot.send(message.chat.id, reply);
  return "replied";
}
