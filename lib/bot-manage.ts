import { z } from "zod";
import { type Context, type Item, type Named, nameOf, pick } from "@/lib/bot-draft";
import type { Intent } from "@/lib/bot-intent";
import { formatDate, parseMoney } from "@/lib/money";
import { encodeId, type Markup } from "@/lib/telegram";

const id = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const accountFields = z.object({ name: z.string(), balance: z.number().int().min(0), includeInNetWorth: z.boolean() });
export type AccountCard = z.infer<typeof accountFields>;

/** What a card holds until Confirm for the pay, goal, limit and account actions. `entryId` and `prev` are filled in at Confirm, so Undo can find what to take back. Read back from bot_drafts, so checked on the way in. */
export const managePayload = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pay"), itemKind: z.enum(["bill", "debt", "installment"]), itemId: id, accountId: id, amount: z.number().int().positive(), date, entryId: id.optional() }),
  z.object({ kind: z.literal("fund"), goalId: id, accountId: id, toAccountId: id, amount: z.number().int().positive(), date, entryId: id.optional() }),
  z.object({ kind: z.literal("limit"), categoryId: id, before: z.number().int().nullable(), after: z.number().int().positive().nullable(), prev: z.object({ budget: z.number().int().nullable() }).nullable().optional() }),
  z.object({ kind: z.literal("account-add"), after: accountFields }),
  z.object({ kind: z.literal("account-edit"), accountId: id, before: accountFields, after: accountFields }),
  z.object({ kind: z.literal("account-remove"), accountId: id, name: z.string() }),
]);
export type ManagePayload = z.infer<typeof managePayload>;

export const manageActions: string[] = ["pay", "fund", "limit", "account-add", "account-edit", "account-remove"];

const names = (list: Named[]) => list.map((item) => item.name).join(", ");
const none = (what: string, text: string | null, list: Named[]) => ({ reply: `I don't have ${what} called "${text}". You have: ${names(list) || "none"}.` });

/** A typed amount in centavos, or null when it is not one. A minus sign is refused: owed money goes in debts, and a balance is never negative. */
const centavos = (text: string) => (/[-−]/.test(text) ? null : parseMoney(text.replace(/[^\d.,]/g, "")));
const isoDate = (value: string | null) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** The account a name points at: undefined when none was named, else the account or a reply. */
function account(text: string | null, ctx: Context): Context["accounts"][number] | undefined | { reply: string } {
  const found = pick(ctx.accounts, text);
  if (found === undefined || typeof found === "object") return found;
  return found === "many" ? { reply: `More than one account matches "${text}": ${names(ctx.accounts)}.` } : none("an account", text, ctx.accounts);
}

/** What a pay, goal, limit or account message means, with every name and number turned into a real id. Pure: the model proposes, nothing here writes. */
export function resolveManage(i: Intent, ctx: Context): { draft: ManagePayload } | { reply: string } {
  if (i.action === "pay") {
    const list = ctx.items.filter((item) => item.kind !== "goal");
    const item = pick(list, i.item);
    if (item === undefined) return { reply: `Which bill, debt or installment? You have: ${names(list) || "none"}.` };
    if (item === "none" || item === "many") return item === "many" ? { reply: `More than one matches "${i.item}": ${names(list)}.` } : none("a bill, debt or installment", i.item, list);
    const from = account(i.account, ctx);
    if (from && "reply" in from) return from;
    const accountId = from?.id ?? (item.receiving ? undefined : item.heldIn) ?? (ctx.lastAccountId && ctx.accounts.some((a) => a.id === ctx.lastAccountId) ? ctx.lastAccountId : ctx.accounts[0]?.id);
    if (!accountId) return { reply: "Add an account in the app first." };
    // An installment is paid one month at a time, so a typed amount is ignored, as in the app.
    const amount = item.kind === "installment" || !i.amount ? item.due : centavos(i.amount);
    if (!amount) return { reply: `I couldn't read the amount "${i.amount}".` };
    return { draft: { kind: "pay", itemKind: item.kind as Exclude<Item["kind"], "goal">, itemId: item.id, accountId, amount, date: isoDate(i.date) ? i.date! : ctx.today } };
  }
  if (i.action === "fund") {
    const goals = ctx.items.filter((item) => item.kind === "goal");
    const goal = pick(goals, i.item);
    if (goal === undefined) return { reply: `Which goal? You have: ${names(goals) || "none"}.` };
    if (goal === "none" || goal === "many") return goal === "many" ? { reply: `More than one goal matches "${i.item}": ${names(goals)}.` } : none("a goal", i.item, goals);
    const amount = i.amount ? centavos(i.amount) : null;
    if (!amount) return { reply: `I couldn't find an amount. Try "add 500 to ${goal.name}".` };
    const [from, to] = [account(i.account, ctx), account(i.toAccount, ctx)];
    if (from && "reply" in from) return from;
    if (to && "reply" in to) return to;
    const toAccountId = to?.id ?? goal.heldIn;
    const accountId = from?.id ?? (ctx.lastAccountId && ctx.lastAccountId !== toAccountId ? ctx.lastAccountId : ctx.accounts.find((a) => a.id !== toAccountId)?.id);
    if (!toAccountId) return { reply: `Say which account it goes to, e.g. "add 500 to ${goal.name} from ${ctx.accounts[0]?.name ?? "BPI"} to ${ctx.accounts[1]?.name ?? "GCash"}".` };
    if (!accountId || accountId === toAccountId) return { reply: "Money moves between two different accounts. Say which account it comes from." };
    return { draft: { kind: "fund", goalId: goal.id, accountId, toAccountId, amount, date: isoDate(i.date) ? i.date! : ctx.today } };
  }
  if (i.action === "limit") {
    const spending = ctx.categories.filter((category) => category.kind === "spending");
    const category = pick(spending, i.category);
    if (category === undefined) return { reply: `Which category? You have: ${names(spending) || "none"}.` };
    if (category === "none" || category === "many") return category === "many" ? { reply: `More than one category matches "${i.category}": ${names(spending)}.` } : none("a category", i.category, spending);
    if (!i.amount) return { reply: `What limit? Try "set ${category.name} to 5000", or "remove the ${category.name} limit".` };
    const amount = centavos(i.amount);
    if (amount === null) return { reply: `I couldn't read the amount "${i.amount}".` };
    return { draft: { kind: "limit", categoryId: category.id, before: ctx.limits[category.id] ?? null, after: amount === 0 ? null : amount } };
  }
  if (i.action === "account-add") {
    const name = i.item?.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return { reply: 'What is the account called? Try "add an account GCash with 500".' };
    if (ctx.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) return { reply: `You already have an account called ${name}.` };
    const balance = i.balance ? centavos(i.balance) : 0;
    if (balance === null) return { reply: `I couldn't read the balance "${i.balance}". A balance is never negative.` };
    return { draft: { kind: "account-add", after: { name, balance, includeInNetWorth: i.include ?? true } } };
  }
  const target = account(i.item, ctx);
  if (target === undefined) return { reply: `Which account? You have: ${names(ctx.accounts)}.` };
  if ("reply" in target) return target;
  if (i.action === "account-remove") return { draft: { kind: "account-remove", accountId: target.id, name: target.name } };
  const before = { name: target.name, balance: target.balance ?? 0, includeInNetWorth: target.includeInNetWorth ?? true };
  const balance = i.balance ? centavos(i.balance) : before.balance;
  if (balance === null) return { reply: `I couldn't read the balance "${i.balance}". A balance is never negative.` };
  const name = i.what?.replace(/\s+/g, " ").trim().slice(0, 60) || before.name;
  const after = { name, balance, includeInNetWorth: i.include ?? before.includeInNetWorth };
  if (JSON.stringify(after) === JSON.stringify(before)) return { reply: `Nothing to change on ${before.name}. Say a new name, a balance, or whether it counts in net worth.` };
  return { draft: { kind: "account-edit", accountId: target.id, before, after } };
}

const accountLine = (a: AccountCard, ctx: Context) => `${a.name} · ${ctx.money(a.balance)}${a.includeInNetWorth ? "" : " · not in net worth"}`;
const itemOf = (p: Extract<ManagePayload, { kind: "pay" }>, ctx: Context): Item | undefined => ctx.items.find((item) => item.id === p.itemId);

export function manageCard(p: ManagePayload, ctx: Context): string {
  const date = (value: string) => `Date: ${formatDate(value)}`;
  if (p.kind === "pay") {
    const item = itemOf(p, ctx);
    const where = item?.heldIn;
    return [
      item?.receiving ? `Receive from ${item.name} ${ctx.money(p.amount)}` : `Pay ${p.itemKind} ${item?.name ?? "?"} ${ctx.money(p.amount)}`,
      `${item?.receiving ? "Into" : "From"}: ${nameOf(ctx.accounts, p.accountId)}`,
      date(p.date),
      ...(where && !item?.receiving ? [`Set aside in: ${nameOf(ctx.accounts, where)}`] : []),
      ...(where && !item?.receiving && where !== p.accountId ? [`The money for ${item!.name} is set aside in ${nameOf(ctx.accounts, where)}, not ${nameOf(ctx.accounts, p.accountId)}.`] : []),
    ].join("\n");
  }
  if (p.kind === "fund") return [`Add money to goal ${ctx.items.find((item) => item.id === p.goalId)?.name ?? "?"} ${ctx.money(p.amount)}`, `From: ${nameOf(ctx.accounts, p.accountId)}`, `To: ${nameOf(ctx.accounts, p.toAccountId)}`, date(p.date)].join("\n");
  if (p.kind === "limit") {
    const show = (value: number | null) => (value === null ? "none" : ctx.money(value));
    return [`Budget limit for ${nameOf(ctx.categories, p.categoryId)}, this month`, `Before: ${show(p.before)}`, `After: ${show(p.after)}`].join("\n");
  }
  if (p.kind === "account-add") return ["New account", accountLine(p.after, ctx)].join("\n");
  if (p.kind === "account-edit") return ["Change this account", `Before: ${accountLine(p.before, ctx)}`, `After: ${accountLine(p.after, ctx)}`].join("\n");
  return `Remove the account ${p.name}?\nType its name to confirm: ${p.name}`;
}

/** One button per account, 3 to a line, for Change account; Back returns to the card. */
export const accountButtons = (draftId: string, accounts: Named[]): Markup => ({
  inline_keyboard: [
    ...Array.from({ length: Math.ceil(accounts.length / 3) }, (_, line) => accounts.slice(line * 3, line * 3 + 3).map((account) => ({ text: account.name, callback_data: `p:${encodeId(draftId)}:${encodeId(account.id)}` }))),
    [{ text: "Back", callback_data: `p:${encodeId(draftId)}` }],
  ],
});

export function manageButtons(draftId: string, p: ManagePayload): Markup {
  const key = encodeId(draftId);
  const cancel = { text: "Cancel", callback_data: `n:${key}` };
  if (p.kind === "account-remove") return { inline_keyboard: [[cancel]] };
  const confirm = { text: "Confirm", callback_data: `y:${key}` };
  return { inline_keyboard: [p.kind === "pay" || p.kind === "fund" ? [confirm, { text: "Change account", callback_data: `g:${key}` }, cancel] : [confirm, cancel]] };
}
