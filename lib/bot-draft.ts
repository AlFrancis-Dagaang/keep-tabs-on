import { z } from "zod";
import type { Intent } from "@/lib/bot-intent";
import type { Saved } from "@/lib/entries";
import { formatDate, parseMoney } from "@/lib/money";

const id = z.uuid();
const fields = z.object({
  type: z.enum(["income", "expense", "transfer"]),
  accountId: id,
  toAccountId: id.nullable(),
  categoryId: id.nullable(),
  amount: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payee: z.string().nullable(),
  note: z.string().nullable(),
  received: z.boolean(),
});
export type Fields = z.infer<typeof fields>;

/** What a card holds until Confirm: the entry as it would be saved, and for an edit what it was. Read back from bot_drafts, so checked on the way in. */
export const payload = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("log"), after: fields }),
  z.object({ kind: z.literal("edit"), entryId: id, before: fields, after: fields }),
  z.object({ kind: z.literal("remove"), entryId: id, before: fields }),
  z.object({ kind: z.literal("pending"), pendingId: id, before: z.string(), after: fields }),
]);
export type Payload = z.infer<typeof payload>;

export type Named = { id: string; name: string };
/** What a bill, debt, installment or goal is to the bot: `due` is what a payment would be now (a bill's left this cycle, a debt's left, an installment's month), `heldIn` the account holding most of its set-aside money. */
export type Item = { kind: "bill" | "debt" | "installment" | "goal"; id: string; name: string; due: number; receiving: boolean; heldIn: string | undefined };
export type Context = {
  today: string;
  money: (centavos: number) => string;
  accounts: (Named & Partial<{ balance: number; includeInNetWorth: boolean; sender: string | null; icon: string | null }>)[];
  items: Item[];
  limits: Record<string, number | null>; // the limit in force this month, by category id
  removing: { draftId: string; accountId: string; name: string } | undefined; // the open "remove this account" card, which waits for its name to be typed
  categories: (Named & { kind: "spending" | "income" })[];
  pending: { id: string; accountId: string; amount: number; direction: "in" | "out"; date: string; note: string; label: string }[];
  entries: (Fields & { id: string })[];
  lastAccountId: string | undefined;
  open: Payload | undefined;
};

export type Resolved =
  | { draft: Payload }
  | { reply: string }
  | { analyze: true }
  | { ask: { measure: "spent" | "income"; period: "today" | "week" | "month"; category?: Named } };

const tidy = (value: string | null, max: number) => value?.replace(/\s+/g, " ").trim().slice(0, max).trim() || null;
const isoDate = (value: string | null) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** The one item a name points at: an exact match, else the only item that contains it or is contained in it. */
export function pick<T extends Named>(list: T[], text: string | null): T | "none" | "many" | undefined {
  const wanted = text?.trim().toLowerCase();
  if (!wanted) return undefined;
  const exact = list.filter((item) => item.name.toLowerCase() === wanted);
  const near = exact.length ? exact : list.filter((item) => item.name.toLowerCase().includes(wanted) || wanted.includes(item.name.toLowerCase()));
  return near.length === 1 ? near[0] : near.length ? "many" : "none";
}

export const nameOf = (list: Named[], id: string | null) => list.find((item) => item.id === id)?.name ?? "?";

/** The entry as lines, for a new card. */
function block(f: Fields, ctx: Context): string {
  const money = ctx.money(f.amount);
  const lines = f.type === "transfer"
    ? [`Transfer ${money}`, `From: ${nameOf(ctx.accounts, f.accountId)}`, `To: ${nameOf(ctx.accounts, f.toAccountId)}`]
    : [`${f.type === "income" ? "Income" : "Expense"} ${money}`, `Category: ${f.categoryId ? nameOf(ctx.categories, f.categoryId) : "?"}`, `${f.type === "income" ? "From" : "What"}: ${f.payee ?? "-"}`, `Account: ${nameOf(ctx.accounts, f.accountId)}`];
  return [...lines, `Date: ${formatDate(f.date)}`, ...(f.note ? [`Note: ${f.note}`] : [])].join("\n");
}
export const oneLine = (f: Fields, ctx: Context) => block(f, ctx).replaceAll("\n", " · ");

/** A pending row as one line, as the list in the prompt and the "before" of a card show it. */
export const pendingLine = (row: Context["pending"][number], ctx: Context) =>
  `${nameOf(ctx.accounts, row.accountId)} · ${row.direction === "in" ? "+" : "−"}${ctx.money(row.amount)} · ${formatDate(row.date)}${row.label ? ` · ${row.label}` : ""}`;

/** Whether the card still needs a category before it can be confirmed. */
export const needsCategory = (p: Payload) => p.kind !== "remove" && p.after.type !== "transfer" && !p.after.categoryId;

export function cardText(p: Payload, ctx: Context): string {
  const text = {
    log: () => `New entry\n${block((p as Extract<Payload, { kind: "log" }>).after, ctx)}`,
    edit: () => { const e = p as Extract<Payload, { kind: "edit" }>; return `Change this entry\nBefore: ${oneLine(e.before, ctx)}\nAfter: ${oneLine(e.after, ctx)}`; },
    remove: () => `Remove this entry?\n${oneLine((p as Extract<Payload, { kind: "remove" }>).before, ctx)}`,
    pending: () => { const e = p as Extract<Payload, { kind: "pending" }>; return `Change this pending row\nBefore: ${e.before}\nAfter: ${oneLine(e.after, ctx)}`; },
  }[p.kind]();
  return needsCategory(p) ? `${text}\nPick a category below.` : text;
}

/** The base entry with whatever the message changed. A category it cannot match comes back null, and the card then asks for one. */
function change(base: Fields, i: Intent, ctx: Context, keepAmount: boolean): { fields: Fields } | { reply: string } {
  const next = { ...base };
  if (i.type) next.type = i.type;
  if (i.amount && !keepAmount) {
    const amount = parseMoney(i.amount.replace(/[^\d.,]/g, ""));
    if (!amount) return { reply: `I couldn't read the amount "${i.amount}".` };
    next.amount = amount;
  }
  for (const [text, key] of [[i.account, "accountId"], [i.toAccount, "toAccountId"]] as const) {
    const found = pick(ctx.accounts, text);
    if (typeof found === "object") next[key] = found.id;
    else if (found) return { reply: found === "many" ? `More than one account matches "${text}": ${ctx.accounts.map((a) => a.name).join(", ")}.` : `I don't have an account called "${text}". You have: ${ctx.accounts.map((a) => a.name).join(", ")}.` };
  }
  if (isoDate(i.date)) next.date = i.date!;
  if (i.what !== null) next.payee = tidy(i.what, 60);
  if (i.note !== null) next.note = tidy(i.note, 200);
  if (next.type === "transfer") {
    next.categoryId = null;
    if (!next.toAccountId || next.toAccountId === next.accountId) return { reply: 'Say which account it goes to, e.g. "move 500 from BPI to GCash".' };
  } else {
    next.toAccountId = null;
    const kind = next.type === "income" ? "income" : "spending";
    const found = pick(ctx.categories.filter((category) => category.kind === kind), i.category);
    if (found !== undefined) next.categoryId = typeof found === "object" ? found.id : null;
    else if (ctx.categories.find((category) => category.id === next.categoryId)?.kind !== kind) next.categoryId = null;
  }
  return { fields: next };
}

/** What a saved entry says in the chat: the amount and category, the chip, and each account's new balance. */
export const savedText = (saved: Saved) => [`Saved ${saved.amount}${saved.category ? ` · ${saved.category}` : ""}`, saved.chip, ...saved.balances.map((account) => `${account.name} now ${account.now}`)].join("\n");

const numbered = (lines: string[]) => lines.map((line, index) => `${index + 1}. ${line}`).join("\n");

/** What a message means, with every name and number turned into a real id. Pure: the model proposes, nothing here writes. */
export function resolveIntent(i: Intent, ctx: Context): Resolved {
  const entry = i.target ? ctx.entries[i.target - 1] : undefined;
  const row = i.target ? ctx.pending[i.target - 1] : undefined;

  if (i.action === "log") {
    const accountId = ctx.lastAccountId && ctx.accounts.some((a) => a.id === ctx.lastAccountId) ? ctx.lastAccountId : ctx.accounts[0]?.id;
    if (!accountId) return { reply: "Add an account in the app first." };
    if (!i.amount) return { reply: 'I couldn\'t find an amount. Try "ate 500 mcdo".' };
    const done = change({ type: "expense", accountId, toAccountId: null, categoryId: null, amount: 1, date: ctx.today, payee: null, note: null, received: false }, i, ctx, false);
    return "reply" in done ? done : { draft: { kind: "log", after: done.fields } };
  }
  if (i.action === "edit" || i.action === "remove") {
    if (!entry) return { reply: ctx.entries.length ? `Which entry? Say it again with more detail:\n${numbered(ctx.entries.map((e) => oneLine(e, ctx)))}` : "There are no recent entries I can change." };
    const { id: entryId, ...before } = entry;
    if (i.action === "remove") return { draft: { kind: "remove", entryId, before } };
    const done = change(before, i, ctx, false);
    return "reply" in done ? done : { draft: { kind: "edit", entryId, before, after: done.fields } };
  }
  if (i.action === "edit-pending") {
    if (!row) return { reply: ctx.pending.length ? `Which pending row? Say it again with the account:\n${numbered(ctx.pending.map((r) => pendingLine(r, ctx)))}` : "Nothing is pending." };
    if (row.direction === "in" && i.type === "transfer") return { reply: "That pending row is money in; a transfer takes money out." };
    const base: Fields = { type: row.direction === "in" ? "income" : "expense", accountId: row.accountId, toAccountId: null, categoryId: null, amount: row.amount, date: row.date, payee: null, note: row.note || null, received: false };
    const done = change(base, i, ctx, true);
    return "reply" in done ? done : { draft: { kind: "pending", pendingId: row.id, before: pendingLine(row, ctx), after: done.fields } };
  }
  if (i.action === "revise") {
    if (!ctx.open) return { reply: "There is no open card to change. Type what to log." };
    if (ctx.open.kind === "remove") return { reply: "That card removes an entry; there is nothing to change on it." };
    const done = change(ctx.open.after, i, ctx, ctx.open.kind === "pending");
    return "reply" in done ? done : { draft: { ...ctx.open, after: done.fields } };
  }
  if (i.action === "ask") {
    const measure = i.measure ?? "spent";
    const category = pick(ctx.categories.filter((c) => c.kind === (measure === "income" ? "income" : "spending")), i.category);
    if (category === "none" || category === "many") return { reply: `I couldn't match the category "${i.category}".` };
    return { ask: { measure, period: i.period ?? "week", category } };
  }
  if (i.action === "analyze") return { analyze: true };
  return { reply: 'I didn\'t get that. Try "ate 500 mcdo", "change the mcdo to 450" or "how much on food this week?".' };
}
