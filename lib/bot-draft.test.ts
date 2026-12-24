import { describe, expect, it } from "vitest";
import { cardText, type Context, needsCategory, resolveIntent } from "./bot-draft";
import { manageCard, resolveManage } from "./bot-manage";
import type { Intent } from "./bot-intent";
import { formatMoney } from "./money";

const [BPI, GCASH, FOOD, SALARY, ENTRY, ROW] = ["1", "2", "3", "4", "5", "6"].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const ctx: Context = {
  today: "2026-12-23",
  money: (centavos) => formatMoney(centavos, "PHP"),
  accounts: [{ id: BPI, name: "BPI" }, { id: GCASH, name: "GCash" }],
  categories: [{ id: FOOD, name: "Food", kind: "spending" }, { id: SALARY, name: "Salary", kind: "income" }],
  pending: [{ id: ROW, accountId: BPI, amount: 50_000, direction: "out", date: "2026-12-22", note: "ref R1", label: "Jollibee" }],
  entries: [{ id: ENTRY, type: "expense", accountId: BPI, toAccountId: null, categoryId: FOOD, amount: 35_000, date: "2026-12-23", payee: "mcdo", note: null, received: false }],
  lastAccountId: GCASH,
  open: undefined,
  items: [],
  limits: {},
  removing: undefined,
};
const said = (fields: Partial<Intent>): Intent => ({ action: "unknown", amount: null, type: null, what: null, category: null, account: null, toAccount: null, date: null, note: null, target: null, measure: null, period: null, item: null, balance: null, include: null, ...fields });

describe("resolveIntent", () => {
  it("logs to the last-used account, today, as an expense, and keeps the category the model named", () => {
    const resolved = resolveIntent(said({ action: "log", amount: "500", what: "mcdo", category: "food" }), ctx);
    expect(resolved).toEqual({ draft: { kind: "log", after: { type: "expense", accountId: GCASH, toAccountId: null, categoryId: FOOD, amount: 50_000, date: "2026-12-23", payee: "mcdo", note: null, received: false } } });
  });

  it("leaves the category empty when it matches none, so the card asks for one", () => {
    const resolved = resolveIntent(said({ action: "log", amount: "500", category: "Zzz" }), ctx);
    if (!("draft" in resolved)) throw new Error("expected a draft");
    expect(needsCategory(resolved.draft)).toBe(true);
    expect(cardText(resolved.draft, ctx)).toContain("Pick a category below.");
  });

  it("answers instead of guessing: no amount, an unknown account, a transfer to the same account", () => {
    expect(resolveIntent(said({ action: "log" }), ctx)).toEqual({ reply: expect.stringContaining("amount") });
    expect(resolveIntent(said({ action: "log", amount: "5", account: "Maya" }), ctx)).toEqual({ reply: expect.stringContaining('"Maya"') });
    expect(resolveIntent(said({ action: "log", amount: "5", type: "transfer", account: "BPI", toAccount: "BPI" }), ctx)).toEqual({ reply: expect.stringContaining("which account") });
    expect(resolveIntent(said({ action: "log", amount: "five" }), ctx)).toEqual({ reply: expect.stringContaining("amount") });
  });

  it("shows before and after for an edit, and only the number the model gave resolves to an entry", () => {
    const resolved = resolveIntent(said({ action: "edit", amount: "450", target: 1 }), ctx);
    if (!("draft" in resolved) || resolved.draft.kind !== "edit") throw new Error("expected an edit");
    expect(resolved.draft.entryId).toBe(ENTRY);
    expect(cardText(resolved.draft, ctx)).toContain("Before: Expense ₱350.00");
    expect(cardText(resolved.draft, ctx)).toContain("After: Expense ₱450.00");
    expect(resolveIntent(said({ action: "edit", amount: "450", target: 9 }), ctx)).toEqual({ reply: expect.stringContaining("Which entry?") });
    expect(resolveIntent(said({ action: "remove", target: null }), ctx)).toEqual({ reply: expect.stringContaining("1. Expense ₱350.00") });
  });

  it("turns a pending row into a transfer and keeps its amount, date and note", () => {
    const resolved = resolveIntent(said({ action: "edit-pending", amount: "999", target: 1, type: "transfer", toAccount: "GCash" }), ctx);
    expect(resolved).toEqual({ draft: { kind: "pending", pendingId: ROW, before: "BPI · −₱500.00 · Dec 22, 2026 · Jollibee", after: { type: "transfer", accountId: BPI, toAccountId: GCASH, categoryId: null, amount: 50_000, date: "2026-12-22", payee: null, note: "ref R1", received: false } } });
  });

  it("refuses a transfer from a pending row that is money in", () => {
    const incoming = { ...ctx, pending: [{ ...ctx.pending[0], direction: "in" as const }] };
    expect(resolveIntent(said({ action: "edit-pending", target: 1, type: "transfer", toAccount: "GCash" }), incoming)).toEqual({ reply: expect.stringContaining("money in") });
  });

  it("revises the open card, but not a removal", () => {
    const open = (resolveIntent(said({ action: "log", amount: "500", category: "Food" }), ctx) as { draft: NonNullable<Context["open"]> }).draft;
    expect(resolveIntent(said({ action: "revise", amount: "450" }), { ...ctx, open })).toMatchObject({ draft: { kind: "log", after: { amount: 45_000, categoryId: FOOD } } });
    expect(resolveIntent(said({ action: "revise", amount: "450" }), ctx)).toEqual({ reply: expect.stringContaining("no open card") });
    const removal = { kind: "remove" as const, entryId: ENTRY, before: ctx.entries[0] };
    expect(resolveIntent(said({ action: "revise", amount: "450" }), { ...ctx, open: removal })).toEqual({ reply: expect.stringContaining("removes an entry") });
  });

  it("turns a question into a period and category for code to total", () => {
    expect(resolveIntent(said({ action: "ask", category: "food", period: "week" }), ctx)).toEqual({ ask: { measure: "spent", period: "week", category: { id: FOOD, name: "Food", kind: "spending" } } });
    expect(resolveIntent(said({ action: "ask", category: "Rent" }), ctx)).toEqual({ reply: expect.stringContaining('"Rent"') });
    expect(resolveIntent(said({ action: "unknown" }), ctx)).toEqual({ reply: expect.stringContaining("didn't get that") });
  });
});

// The pay, goal, limit and account messages: the model only names things, code turns them into ids.
describe("resolveManage", () => {
  const [BILL, DEBT, PHONE, GOAL] = ["a", "b", "c", "d"].map((n) => `00000000-0000-4000-8000-0000000000${n}1`);
  const withItems: Context = {
    ...ctx,
    accounts: [{ id: BPI, name: "BPI", balance: 100_000, includeInNetWorth: true }, { id: GCASH, name: "GCash", balance: 5_000, includeInNetWorth: false }],
    items: [
      { kind: "bill", id: BILL, name: "Meralco", due: 30_000, receiving: false, heldIn: GCASH },
      { kind: "debt", id: DEBT, name: "Ana", due: 20_000, receiving: true, heldIn: undefined },
      { kind: "installment", id: PHONE, name: "Phone", due: 4_000, receiving: false, heldIn: undefined },
      { kind: "goal", id: GOAL, name: "Laptop", due: 0, receiving: false, heldIn: undefined },
    ],
    limits: { [FOOD]: 400_000 },
  };

  it("pays what is due from the account holding the set-aside, and the card warns about another", () => {
    const resolved = resolveManage(said({ action: "pay", item: "meralco" }), withItems);
    expect(resolved).toEqual({ draft: { kind: "pay", itemKind: "bill", itemId: BILL, accountId: GCASH, amount: 30_000, date: "2026-12-23" } });
    if (!("draft" in resolved)) throw new Error("expected a draft");
    expect(manageCard(resolved.draft, withItems)).toContain("Set aside in: GCash");
    expect(manageCard(resolved.draft, withItems)).not.toContain("is set aside in");
    const other = resolveManage(said({ action: "pay", item: "Meralco", account: "BPI" }), withItems);
    if (!("draft" in other)) throw new Error("expected a draft");
    expect(manageCard(other.draft, withItems)).toContain("The money for Meralco is set aside in GCash, not BPI.");
  });

  it("uses an installment's own amount, a typed amount on a bill, and refuses what it cannot read", () => {
    expect(resolveManage(said({ action: "pay", item: "Phone", amount: "999" }), withItems)).toMatchObject({ draft: { itemKind: "installment", amount: 4_000 } });
    expect(resolveManage(said({ action: "pay", item: "Meralco", amount: "120.50" }), withItems)).toMatchObject({ draft: { amount: 12_050 } });
    expect(resolveManage(said({ action: "pay", item: "Meralco", amount: "lots" }), withItems)).toEqual({ reply: expect.stringContaining("amount") });
    expect(resolveManage(said({ action: "pay", item: "Water" }), withItems)).toEqual({ reply: expect.stringContaining("Meralco, Ana, Phone") });
    expect(resolveManage(said({ action: "pay" }), withItems)).toEqual({ reply: expect.stringContaining("Which bill, debt or installment?") });
  });

  it("adds money to a goal only with two different accounts, and asks for the missing one", () => {
    expect(resolveManage(said({ action: "fund", item: "Laptop", amount: "500" }), withItems)).toEqual({ reply: expect.stringContaining("Say which account it goes to") });
    expect(resolveManage(said({ action: "fund", item: "Laptop", amount: "500", account: "BPI", toAccount: "BPI" }), withItems)).toEqual({ reply: expect.stringContaining("two different accounts") });
    expect(resolveManage(said({ action: "fund", item: "Laptop", amount: "500", account: "BPI", toAccount: "GCash" }), withItems)).toMatchObject({ draft: { kind: "fund", goalId: GOAL, accountId: BPI, toAccountId: GCASH, amount: 50_000 } });
  });

  it("sets or removes a limit with the old one shown, and never removes one on a missing amount", () => {
    expect(resolveManage(said({ action: "limit", category: "food", amount: "5000" }), withItems)).toEqual({ draft: { kind: "limit", categoryId: FOOD, before: 400_000, after: 500_000 } });
    expect(resolveManage(said({ action: "limit", category: "food", amount: "0" }), withItems)).toMatchObject({ draft: { after: null } });
    expect(resolveManage(said({ action: "limit", category: "food" }), withItems)).toEqual({ reply: expect.stringContaining("What limit?") });
    expect(resolveManage(said({ action: "limit", category: "Salary", amount: "5" }), withItems)).toEqual({ reply: expect.stringContaining('"Salary"') });
  });

  it("shows before and after for an account edit, refuses a minus sign, a duplicate name and a no-op", () => {
    const edit = resolveManage(said({ action: "account-edit", item: "GCash", balance: "90", include: true }), withItems);
    if (!("draft" in edit)) throw new Error("expected a draft");
    expect(manageCard(edit.draft, withItems)).toBe(`Change this account\nBefore: GCash · ${ctx.money(5_000)} · not in net worth\nAfter: GCash · ${ctx.money(9_000)}`);
    expect(resolveManage(said({ action: "account-edit", item: "GCash", balance: "-5" }), withItems)).toEqual({ reply: expect.stringContaining("never negative") });
    expect(resolveManage(said({ action: "account-edit", item: "GCash" }), withItems)).toEqual({ reply: expect.stringContaining("Nothing to change") });
    expect(resolveManage(said({ action: "account-add", item: "bpi" }), withItems)).toEqual({ reply: expect.stringContaining("already have") });
    expect(resolveManage(said({ action: "account-add", item: "Maya", balance: "500" }), withItems)).toEqual({ draft: { kind: "account-add", after: { name: "Maya", balance: 50_000, includeInNetWorth: true } } });
  });
});
