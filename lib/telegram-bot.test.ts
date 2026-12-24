import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, aiUsage, bills, botDrafts, budgetMonths, categories, debts, goals, installments, pendingImports, settings, telegramUpdates, transactions } from "../db/schema";
import { analysisCalls } from "./bot-analysis";
import { dailyCalls, type Intent, maxInput, maxReply } from "./bot-intent";
import { withUser } from "./db";
import { formatMoney } from "./money";
import type { Markup } from "./telegram";
import { handleUpdate, runText, sendNightly, weekText } from "./telegram-bot";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const OWNER = 6321405271;
const money = (centavos: number) => formatMoney(centavos, "PHP");
const message = (id: number, text: string, from = OWNER) => ({ update_id: id, message: { text, from: { id: from }, chat: { id: from } } });
const tap = (id: number, data: string, from = OWNER) => ({ update_id: id, callback_query: { id: `cb${id}`, data, from: { id: from }, message: { message_id: 5, text: "card", chat: { id: from } } } });

// A model that answers with one intent, and remembers the prompts it was given.
function says(fields: Partial<Intent>) {
  const prompts: string[] = [];
  const answer: Intent = { action: "unknown", amount: null, type: null, what: null, category: null, account: null, toAccount: null, date: null, note: null, target: null, measure: null, period: null, item: null, balance: null, include: null, ...fields };
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      return {
        content: [{ type: "text", text: JSON.stringify(answer) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 300, noCache: 300, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 30, text: 30, reasoning: undefined } },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}
const as = (letter: string, callback: string) => `${letter}${callback.slice(1)}`; // y:<draft> becomes n:<draft>

// A Bot that records what it was asked to send or edit.
function fakeBot() {
  const sent: { text: string; markup?: Markup }[] = [];
  const edits: { text: string; markup?: Markup }[] = [];
  const bot = {
    send: async (_: number, text: string, markup?: Markup) => void sent.push({ text, markup }),
    edit: async (_: number, __: number, text: string, markup?: Markup) => void edits.push({ text, markup }),
    answer: async () => undefined,
  };
  return { sent, edits, bot };
}
const buttons = (markup?: Markup) => markup?.inline_keyboard.flat() ?? [];
const data = (markup: Markup | undefined, label: string) => buttons(markup).find((button) => button.text === label)!.callback_data;

// Runs against the dev database as app_user, like ingest.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("Telegram bot", () => {
  async function setup(userId: string) {
    await withUser(userId, (tx) => tx.insert(settings).values({ userId }));
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Bot test", startingBalance: 500_000 }).returning());
    await withUser(userId, (tx) => tx.insert(transactions).values([
      { userId, type: "income", amount: 10_000, date: "2026-12-22", accountId: account.id },
      { userId, type: "expense", amount: 4_000, date: "2026-12-22", accountId: account.id },
      { userId, type: "expense", amount: 9_999, date: "2026-12-14", accountId: account.id }, // last week
    ]));
    await withUser(userId, (tx) => tx.insert(categories).values([{ userId, name: "Food", kind: "spending" }, { userId, name: "Salary", kind: "income" }]));
    await withUser(userId, (tx) => tx.insert(pendingImports).values([1, 2].map((n) => ({ userId, source: "paste" as const, accountId: account.id, amount: 1_000, direction: "out" as const, date: "2026-12-22", originalText: "t", externalId: null, reference: `R${n}` }))));
    return account;
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(telegramUpdates).where(eq(telegramUpdates.userId, userId));
      await tx.delete(botDrafts).where(eq(botDrafts.userId, userId));
      await tx.delete(aiUsage).where(eq(aiUsage.userId, userId));
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      for (const table of [bills, debts, installments, goals, budgetMonths]) await tx.delete(table).where(eq(table.userId, userId));
      await tx.delete(categories).where(eq(categories.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
      await tx.delete(settings).where(eq(settings.userId, userId));
    });
  const saved = (userId: string) => withUser(userId, (tx) => tx.select().from(telegramUpdates));

  it("gives a stranger no reply and writes nothing", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, edits, bot } = fakeBot();
    try {
      expect(await handleUpdate(user, OWNER, message(1, "Accounts", 111), bot)).toBe("stranger");
      expect(await handleUpdate(user, OWNER, { update_id: 2 }, bot)).toBe("ignored");
      expect(await handleUpdate(user, OWNER, tap(3, `s:${"A".repeat(22)}`, 111), bot)).toBe("stranger");
      expect(sent).toEqual([]);
      expect(edits).toEqual([]);
      expect(await saved(user)).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });

  it("answers the owner once and ignores the same update id", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      expect(await handleUpdate(user, OWNER, message(7, "Accounts"), bot)).toBe("replied");
      expect(await handleUpdate(user, OWNER, message(7, "Accounts"), bot)).toBe("repeat");
      expect(sent).toHaveLength(1);
      expect(await saved(user)).toHaveLength(1);
    } finally {
      await cleanup(user);
    }
  });

  it("answers /help, help and /start with the list of commands, with no model call", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      for (const [n, text] of ["/help", "Help", "/start"].entries()) await handleUpdate(user, OWNER, message(n + 1, text), bot); // no model given: a model call would fail
      expect(sent).toHaveLength(3);
      for (const reply of sent) for (const example of ["Accounts · Pending · This week", "/cost", "ate 500 mcdo", "pay Meralco", "add 500 to Laptop", "set food budget to 6000", "add an account Maya", "Nothing is saved until you tap Confirm"]) expect(reply.text).toContain(example);
      expect(await withUser(user, (tx) => tx.select().from(aiUsage))).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });

  it("builds the three replies from the database", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      for (const [n, text] of ["Accounts", "Pending", "This week"].entries()) await handleUpdate(user, OWNER, message(n + 1, text), bot);
      const texts = sent.map((reply) => reply.text);
      expect(texts[0]).toContain(`Bot test: ${money(500_000 + 10_000 - 4_000 - 9_999)}`);
      expect(texts[0]).toContain(`Net worth: ${money(496_001)}`);
      expect(texts[0]).toContain(`Set aside: ${money(0)}`);
      expect(texts.slice(1, 3)).toEqual([expect.stringContaining("−₱10.00"), expect.stringContaining("−₱10.00")]); // the two pending cards
      expect(texts[3]).toMatch(/^This week, /);
    } finally {
      await cleanup(user);
    }
  });

  it("totals the week Monday to Sunday and shows a negative left with a minus", async () => {
    const user = randomUUID();
    await setup(user);
    try {
      // 2026-12-23 is a Wednesday: the week is Dec 21 to Dec 27, so last week's ₱99.99 is left out.
      expect(await withUser(user, (tx) => weekText(tx, user, "2026-12-23", money))).toBe("This week, Dec 21, 2026 to Dec 27, 2026\nIncome: ₱100.00\nSpent: ₱40.00\nLeft: ₱60.00");
      expect(await withUser(user, (tx) => weekText(tx, user, "2026-12-16", money))).toContain("Left: −₱99.99");
    } finally {
      await cleanup(user);
    }
  });

  const entriesOf = (userId: string) => withUser(userId, (tx) => tx.select().from(transactions).where(eq(transactions.userId, userId)));
  const pendingOf = (userId: string) => withUser(userId, (tx) => tx.select().from(pendingImports).where(eq(pendingImports.userId, userId)));

  it("lists each pending row with category buttons that fit Telegram's limit", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "Pending"), bot);
      expect(sent).toHaveLength(2);
      expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(["Food", "Skip"]); // an expense row offers no income category
      for (const button of buttons(sent[0].markup)) expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);
    } finally {
      await cleanup(user);
    }
  });

  it("saves on a category tap, says the balance, and Undo returns the row to pending", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, edits, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "Pending"), bot);
      await handleUpdate(user, OWNER, tap(2, data(sent[0].markup, "Food")), bot);
      expect(edits[0].text).toContain("Saved −₱10.00 · Food");
      expect(edits[0].text).toContain(`Bot test now ${money(496_001 - 1_000)}`);
      expect((await entriesOf(user)).filter((entry) => entry.note === "ref R2" || entry.note === "ref R1")).toHaveLength(1);
      expect((await pendingOf(user)).filter((row) => row.status === "confirmed")).toHaveLength(1);

      await handleUpdate(user, OWNER, tap(3, data(edits[0].markup, "Undo")), bot);
      expect(edits[1].text).toBe("Undone. It is back in Pending.");
      expect(await entriesOf(user)).toHaveLength(3);
      expect((await pendingOf(user)).every((row) => row.status === "pending" && row.entryId === null)).toBe(true);

      await handleUpdate(user, OWNER, tap(4, data(edits[0].markup, "Undo")), bot); // a second tap on the same button
      expect(edits[2].text).toBe("Already handled.");
      expect(await entriesOf(user)).toHaveLength(3);
    } finally {
      await cleanup(user);
    }
  });

  it("tells the owner in the chat when a tap fails", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "pending"), bot);
      await handleUpdate(user, OWNER, tap(2, data(sent[0].markup, "Skip")),{ ...bot, edit: async () => { throw new Error("Telegram editMessageText answered 400"); } });
      expect(sent.at(-1)!.text).toBe("That tap failed: Telegram editMessageText answered 400");
    } finally {
      await cleanup(user);
    }
  });

  it("saves once when the same button is tapped twice", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, edits, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "Pending"), bot);
      const food = data(sent[0].markup, "Food");
      await handleUpdate(user, OWNER, tap(2, food), bot);
      await handleUpdate(user, OWNER, tap(3, food), bot);
      expect(edits[1].text).toBe("Already handled.");
      expect(await entriesOf(user)).toHaveLength(4);
    } finally {
      await cleanup(user);
    }
  });

  it("says Not saved and leaves the row pending when the account would go below zero", async () => {
    const user = randomUUID();
    const account = await setup(user);
    await withUser(user, (tx) => tx.update(pendingImports).set({ amount: 600_000 }).where(eq(pendingImports.reference, "R1")));
    const { sent, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "Pending"), bot);
      const big = sent.find((card) => card.text.includes("₱6,000.00"))!;
      await handleUpdate(user, OWNER, tap(2, data(big.markup, "Food")), bot);
      expect(sent.at(-1)!.text).toBe(`Not saved: Only ${money(496_001)} in ${account.name}.`);
      expect(await entriesOf(user)).toHaveLength(3);
      expect((await pendingOf(user)).every((row) => row.status === "pending")).toBe(true);
    } finally {
      await cleanup(user);
    }
  });

  it("offers Same, skip and Import anyway for a look-alike", async () => {
    const user = randomUUID();
    const account = await setup(user);
    await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "expense", amount: 1_000, date: "2026-12-22", accountId: account.id, payee: "Jollibee" }));
    const { sent, edits, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "Pending"), bot);
      expect(sent[0].text).toContain("Looks like Jollibee on Dec 22, 2026");
      expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(["Same, skip", "Import anyway"]);

      await handleUpdate(user, OWNER, tap(2, data(sent[0].markup, "Import anyway")), bot);
      expect(buttons(edits[0].markup).map((button) => button.text)).toEqual(["Food", "Skip"]);

      await handleUpdate(user, OWNER, tap(3, data(sent[1].markup, "Same, skip")), bot);
      expect(edits[1].text).toBe("Skipped.");
      expect((await pendingOf(user)).filter((row) => row.status === "skipped")).toHaveLength(1);
    } finally {
      await cleanup(user);
    }
  });

  // The typed path. Every case below runs against the dev database with a model that returns a fixed intent.
  describe("typed messages", () => {
    const manilaToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
    let next = 1000;
    const type = (user: string, text: string, bot: ReturnType<typeof fakeBot>["bot"], fields: Partial<Intent>) => {
      const { model, prompts } = says(fields);
      return handleUpdate(user, OWNER, message(next++, text), bot, { model }).then(() => prompts);
    };
    const press = (user: string, callback: string, bot: ReturnType<typeof fakeBot>["bot"]) => handleUpdate(user, OWNER, tap(next++, callback), bot);
    const entries = (user: string) => withUser(user, (tx) => tx.select().from(transactions));
    const usage = (user: string) => withUser(user, (tx) => tx.select().from(aiUsage));
    const drafts = (user: string) => withUser(user, (tx) => tx.select().from(botDrafts));
    const pendingLeft = (user: string) => withUser(user, (tx) => tx.select().from(pendingImports).where(eq(pendingImports.status, "pending")));

    it("shows a card for 'ate 500 mcdo' and saves nothing until Confirm", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, edits, bot } = fakeBot();
      try {
        const before = (await entries(user)).length;
        await type(user, "ate 500 mcdo", bot, { action: "log", amount: "500", what: "mcdo", category: "Food" });
        expect(sent[0].text).toMatch(new RegExp(`^New entry\nExpense ${money(50_000)}\nCategory: Food\nWhat: mcdo\nAccount: Bot test\nDate: `));
        expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(["Confirm", "Change account", "Edit", "Cancel"]);
        expect(await entries(user)).toHaveLength(before);
        expect(await usage(user)).toMatchObject([{ feature: "bot-intent", inputTokens: 300, outputTokens: 30 }]);

        const confirm = data(sent[0].markup, "Confirm");
        await press(user, confirm, bot);
        expect(edits[0].text).toContain(`Saved −${money(50_000)} · Food`);
        expect(await entries(user)).toHaveLength(before + 1);
        expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ payee: "mcdo", amount: 50_000, type: "expense", date: manilaToday })]));
        await press(user, confirm, bot);
        expect(edits[1].text).toBe("Already handled.");
        expect(await entries(user)).toHaveLength(before + 1);
      } finally {
        await cleanup(user);
      }
    });

    it("saves nothing on Cancel, on a forged, expired or repeated card", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, edits, bot } = fakeBot();
      try {
        const before = (await entries(user)).length;
        await type(user, "ate 500 mcdo", bot, { action: "log", amount: "500", category: "Food" });
        await press(user, as("n", data(sent[0].markup, "Confirm")), bot);
        expect(edits[0].text).toBe("Cancelled.");
        await press(user, data(sent[0].markup, "Confirm"), bot);
        await press(user, `y:${"A".repeat(22)}`, bot);
        await type(user, "ate 600 jollibee", bot, { action: "log", amount: "600", category: "Food" });
        await withUser(user, (tx) => tx.update(botDrafts).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(botDrafts.status, "open")));
        await press(user, data(sent[1].markup, "Confirm"), bot);
        expect(edits.slice(1).map((edit) => edit.text)).toEqual(["Already handled.", "Already handled.", "Already handled."]);
        expect(await entries(user)).toHaveLength(before);
      } finally {
        await cleanup(user);
      }
    });

    it("asks for a category with buttons when none matches, then Change account picks another", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, edits, bot } = fakeBot();
      try {
        const [gcash] = await withUser(user, (tx) => tx.insert(accounts).values({ userId: user, name: "GCash", startingBalance: 100_000 }).returning());
        await type(user, "ate 500 mcdo", bot, { action: "log", amount: "500", what: "mcdo", category: "Zzz", account: "Bot test" });
        expect(sent[0].text).toContain("Category: ?");
        expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(["Food", "Cancel"]);
        await press(user, data(sent[0].markup, "Food"), bot);
        expect(buttons(edits[0].markup).map((button) => button.text)).toEqual(["Confirm", "Change account", "Edit", "Cancel"]);
        await press(user, data(edits[0].markup, "Change account"), bot);
        expect(buttons(edits[1].markup).map((button) => button.text)).toEqual(["Bot test", "GCash", "Back"]);
        await press(user, data(edits[1].markup, "GCash"), bot);
        expect(edits[2].text).toContain("Account: GCash");
        await press(user, data(edits[2].markup, "Confirm"), bot);
        expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: gcash.id, payee: "mcdo" })]));
      } finally {
        await cleanup(user);
      }
    });

    it("says Not saved and keeps the card open when the entry would take an account below zero", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, bot } = fakeBot();
      try {
        const before = (await entries(user)).length;
        await type(user, "ate 99999 steak", bot, { action: "log", amount: "99999", category: "Food" });
        await press(user, data(sent[0].markup, "Confirm"), bot);
        expect(sent[1].text).toMatch(/^Not saved: Only /);
        expect(await entries(user)).toHaveLength(before);
        expect((await drafts(user))[0].status).toBe("open");
      } finally {
        await cleanup(user);
      }
    });

    it("shows before and after for an edit and for a removal, and changes the entry only on Confirm", async () => {
      const user = randomUUID();
      const account = await setup(user);
      const { sent, edits, bot } = fakeBot();
      try {
        const [mcdo] = await withUser(user, async (tx) => {
          const [category] = await tx.select().from(categories).where(eq(categories.name, "Food"));
          return tx.insert(transactions).values({ userId: user, type: "expense", amount: 35_000, date: manilaToday, accountId: account.id, categoryId: category.id, payee: "mcdo" }).returning();
        });
        await type(user, "change the mcdo to 450", bot, { action: "edit", amount: "450", target: 1 });
        expect(sent[0].text).toContain(`Before: Expense ${money(35_000)}`);
        expect(sent[0].text).toContain(`After: Expense ${money(45_000)}`);
        expect((await entries(user)).find((row) => row.id === mcdo.id)!.amount).toBe(35_000);
        await press(user, data(sent[0].markup, "Confirm"), bot);
        expect(edits[0].text).toMatch(/^Updated\./);
        expect((await entries(user)).find((row) => row.id === mcdo.id)!.amount).toBe(45_000);

        await type(user, "remove the mcdo", bot, { action: "remove", target: 1 });
        expect(sent[1].text).toContain("Remove this entry?");
        await press(user, as("n", data(sent[1].markup, "Remove")), bot);
        expect((await entries(user)).some((row) => row.id === mcdo.id)).toBe(true);
        await type(user, "remove the mcdo", bot, { action: "remove", target: 1 });
        await press(user, data(sent[2].markup, "Remove"), bot);
        expect(edits.at(-1)!.text).toBe("Removed.");
        expect((await entries(user)).some((row) => row.id === mcdo.id)).toBe(false);
      } finally {
        await cleanup(user);
      }
    });

    it("answers a question with the same figure as the This week button, for all spending and for one category", async () => {
      const user = randomUUID();
      const account = await setup(user);
      const { sent, bot } = fakeBot();
      try {
        const [food] = await withUser(user, (tx) => tx.select().from(categories).where(eq(categories.name, "Food")));
        await withUser(user, (tx) => tx.insert(transactions).values([
          { userId: user, type: "expense", amount: 12_300, date: manilaToday, accountId: account.id, categoryId: food.id },
          { userId: user, type: "expense", amount: 7_700, date: manilaToday, accountId: account.id },
        ]));
        const before = (await entries(user)).length;
        await handleUpdate(user, OWNER, message(next++, "This week"), bot);
        const week = /Spent: (.*)/.exec(sent[0].text)![1];
        await type(user, "how much this week?", bot, { action: "ask", measure: "spent", period: "week" });
        expect(sent[1].text).toMatch(new RegExp(`^Spent this week, .*: ${week}$`));
        await type(user, "how much on food this week?", bot, { action: "ask", category: "food", measure: "spent", period: "week" });
        expect(sent[2].text).toMatch(new RegExp(`^Spent on Food this week, .*: ${money(12_300)}$`));
        expect(await entries(user)).toHaveLength(before); // asking writes nothing
      } finally {
        await cleanup(user);
      }
    });

    it("turns a pending row into a transfer: a card with before and after, one saved entry only on Confirm, and Undo", async () => {
      const user = randomUUID();
      const account = await setup(user);
      const { sent, edits, bot } = fakeBot();
      try {
        const [gcash] = await withUser(user, (tx) => tx.insert(accounts).values({ userId: user, name: "GCash", startingBalance: 0 }).returning());
        const before = (await entries(user)).length;
        await type(user, "make the pending 10 a transfer to GCash", bot, { action: "edit-pending", amount: "10", target: 1, type: "transfer", toAccount: "GCash" });
        expect(sent[0].text).toContain("Change this pending row\nBefore: Bot test · −₱10.00");
        expect(sent[0].text).toMatch(/After: Transfer ₱10\.00 · From: Bot test · To: GCash · Date: .* · Note: ref R\d/);
        expect(await entries(user)).toHaveLength(before);
        expect(await pendingLeft(user)).toHaveLength(2);

        await press(user, data(sent[0].markup, "Confirm"), bot);
        const made = (await entries(user)).filter((row) => row.type === "transfer");
        expect(made).toMatchObject([{ accountId: account.id, toAccountId: gcash.id, amount: 1_000 }]);
        const [row] = await withUser(user, (tx) => tx.select().from(pendingImports).where(eq(pendingImports.status, "confirmed")));
        expect(row.entryId).toBe(made[0].id);
        expect(made[0].note).toBe(`ref ${row.reference}`);

        await press(user, data(edits[0].markup, "Undo"), bot); // the same Undo as a pending card
        expect((await entries(user)).filter((entry) => entry.type === "transfer")).toHaveLength(0);
        expect(await pendingLeft(user)).toHaveLength(2);
      } finally {
        await cleanup(user);
      }
    });

    it("asks which one when the model cannot pick, and cuts a long reply", async () => {
      const user = randomUUID();
      const account = await setup(user);
      const { sent, bot } = fakeBot();
      try {
        await type(user, "change the pending 10", bot, { action: "edit-pending", amount: "10", target: null, type: "transfer", toAccount: "GCash" });
        expect(sent[0].text).toMatch(/^Which pending row\?/);
        expect(sent[0].markup).toBeUndefined();
        await withUser(user, (tx) => tx.insert(transactions).values(Array.from({ length: 15 }, (_, n) => ({ userId: user, type: "expense" as const, amount: 1_000 + n, date: manilaToday, accountId: account.id, payee: "x".repeat(40) }))));
        await type(user, "change it", bot, { action: "edit", amount: "5", target: null });
        expect(sent[1].text).toMatch(/^Which entry\?/);
        expect(sent[1].text.length).toBeLessThanOrEqual(maxReply);
        expect(await pendingLeft(user)).toHaveLength(2);
      } finally {
        await cleanup(user);
      }
    });

    it("still writes an ai_usage row when the model returns no answer", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, bot } = fakeBot();
      const empty = new MockLanguageModelV4({
        doGenerate: async () => ({ content: [], finishReason: { unified: "length", raw: undefined }, usage: { inputTokens: { total: 300, noCache: 300, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 400, text: 0, reasoning: 400 } }, warnings: [] }),
      });
      try {
        await handleUpdate(user, OWNER, message(next++, "ate 500 mcdo"), bot, { model: empty });
        expect(sent[0].text).toMatch(/^I didn't get that/);
        expect(await usage(user)).toHaveLength(1);
        expect(await drafts(user)).toHaveLength(0);
      } finally {
        await cleanup(user);
      }
    });

    it("writes one ai_usage row per call, cuts the typed message, and stops at the daily limit without calling the model", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, bot } = fakeBot();
      try {
        const prompts = await type(user, "a".repeat(maxInput + 50), bot, { action: "unknown" });
        expect(prompts[0]).toContain("a".repeat(maxInput));
        expect(prompts[0]).not.toContain("a".repeat(maxInput + 1));
        await type(user, "hello again", bot, { action: "unknown" });
        expect(await usage(user)).toHaveLength(2);
        await withUser(user, (tx) => tx.insert(aiUsage).values(Array.from({ length: dailyCalls - 2 }, () => ({ userId: user, model: "test", feature: "bot-intent" }))));
        const refused = await type(user, "ate 500 mcdo", bot, { action: "log", amount: "500" });
        expect(refused).toEqual([]); // the model was never called
        expect(sent.at(-1)!.text).toMatch(/^Daily limit reached/);
        expect(await usage(user)).toHaveLength(dailyCalls);
      } finally {
        await cleanup(user);
      }
    });

    describe("pay and manage", () => {
      const bill = (user: string) => withUser(user, async (tx) => (await tx.insert(bills).values({ userId: user, name: "Meralco", amount: 30_000, nextDueDate: "2026-12-25", dueDay: 25, repeat: "monthly" }).returning())[0]);
      const account = (user: string, name: string, fields: Partial<typeof accounts.$inferInsert> = {}) => withUser(user, async (tx) => (await tx.insert(accounts).values({ userId: user, name, startingBalance: 100_000, ...fields }).returning())[0]);
      const billRow = (user: string, id: string) => withUser(user, async (tx) => (await tx.select().from(bills).where(eq(bills.id, id)))[0]);
      const names = ["Confirm", "Change account", "Cancel"];

      it("pays a bill from a card, then takes it back with Undo and reopens the cycle", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, edits, bot } = fakeBot();
        try {
          const meralco = await bill(user);
          const before = (await entries(user)).length;
          await type(user, "pay Meralco", bot, { action: "pay", item: "Meralco" });
          expect(sent[0].text).toMatch(new RegExp(`^Pay bill Meralco ${money(30_000)}\nFrom: Bot test\nDate: `));
          expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(names);
          expect(await entries(user)).toHaveLength(before);
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(edits[0].text).toContain("Paid in full");
          expect(edits[0].text).not.toContain("Recorded.");
          expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ billId: meralco.id, amount: 30_000, type: "expense" })]));
          expect((await billRow(user, meralco.id)).nextDueDate).toBe("2027-01-25");
          await press(user, data(edits[0].markup, "Undo"), bot);
          expect(edits[1].text).toBe("Undone.");
          expect(await entries(user)).toHaveLength(before);
          expect((await billRow(user, meralco.id)).nextDueDate).toBe("2026-12-25");
          await press(user, data(edits[0].markup, "Undo"), bot);
          expect(edits[2].text).toBe("Already handled.");
        } finally {
          await cleanup(user);
        }
      });

      it("suggests the account holding the bill's set-aside and warns when another is picked", async () => {
        const user = randomUUID();
        const main = await setup(user);
        const gcash = await account(user, "GCash", { startingBalance: 0 });
        const { sent, edits, bot } = fakeBot();
        try {
          const meralco = await bill(user);
          await withUser(user, (tx) => tx.insert(transactions).values({ userId: user, type: "transfer", amount: 30_000, date: "2026-12-22", accountId: main.id, toAccountId: gcash.id, setAsideBillId: meralco.id }));
          await type(user, "pay Meralco", bot, { action: "pay", item: "Meralco" });
          expect(sent[0].text).toContain("From: GCash");
          expect(sent[0].text).toContain("Set aside in: GCash");
          expect(sent[0].text).not.toContain("is set aside in");
          await press(user, data(sent[0].markup, "Change account"), bot);
          await press(user, data(edits[0].markup, "Bot test"), bot);
          expect(edits[1].text).toContain("From: Bot test");
          expect(edits[1].text).toContain("The money for Meralco is set aside in GCash, not Bot test.");
        } finally {
          await cleanup(user);
        }
      });

      it("says a payment from a not-in-net-worth account is recorded but not counted as spent", async () => {
        const user = randomUUID();
        await setup(user);
        const wallet = await account(user, "Wallet", { includeInNetWorth: false });
        const { sent, edits, bot } = fakeBot();
        try {
          await bill(user);
          await type(user, "pay Meralco from Wallet", bot, { action: "pay", item: "Meralco", account: "Wallet" });
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(edits[0].text).toMatch(/^Recorded\. Not counted as spent, it was counted when set aside\nPaid in full/);
          expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: wallet.id, amount: 30_000 })]));
        } finally {
          await cleanup(user);
        }
      });

      it("pays an installment's month and receives on a debt owed to the owner, each from a card", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, edits, bot } = fakeBot();
        try {
          await withUser(user, (tx) => tx.insert(installments).values({ userId: user, name: "Phone", monthlyAmount: 4_000, months: 3, dueDay: 25, nextDueDate: "2026-12-25" }));
          await withUser(user, (tx) => tx.insert(debts).values({ userId: user, name: "Ana", direction: "owed", total: 100_000, deadline: "2027-06-01" }));
          await type(user, "pay phone 9999", bot, { action: "pay", item: "phone", amount: "9999" });
          expect(sent[0].text).toContain(`Pay installment Phone ${money(4_000)}`); // the typed amount is ignored
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(edits[0].text).toContain("Paid");
          await type(user, "Ana paid me 500", bot, { action: "pay", item: "Ana", amount: "500" });
          expect(sent[1].text).toContain(`Receive from Ana ${money(50_000)}`);
          await press(user, data(sent[1].markup, "Confirm"), bot);
          expect(edits[1].text).toContain("Received");
          expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ amount: 4_000, type: "expense" }), expect.objectContaining({ amount: 50_000, type: "income" })]));
        } finally {
          await cleanup(user);
        }
      });

      it("refuses a payment over the balance with the app's words, and a forged card of another user's bill", async () => {
        const user = randomUUID();
        const other = randomUUID();
        await setup(user);
        const poor = await account(user, "Poor", { startingBalance: 1_000 });
        const { sent, bot } = fakeBot();
        try {
          await withUser(other, (tx) => tx.insert(settings).values({ userId: other }));
          const theirs = await bill(other);
          await bill(user);
          const before = (await entries(user)).length;
          await type(user, "pay Meralco from Poor", bot, { action: "pay", item: "Meralco", account: "Poor" });
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(sent[1].text).toBe(`Not saved: Only ${money(1_000)} in Poor.`);
          const [forged] = await withUser(user, (tx) => tx.insert(botDrafts).values({ userId: user, kind: "pay", payload: { kind: "pay", itemKind: "bill", itemId: theirs.id, accountId: poor.id, amount: 100, date: "2026-12-24" } }).returning());
          await press(user, `y:${Buffer.from(forged.id.replaceAll("-", ""), "hex").toString("base64url")}`, bot);
          expect(sent[2].text).toBe("Not saved: This bill is gone. Close and refresh.");
          expect(await entries(user)).toHaveLength(before);
        } finally {
          await cleanup(user);
          await cleanup(other);
        }
      });

      it("adds money to a goal as a linked transfer, asks for the account when it has none, and Undo removes it", async () => {
        const user = randomUUID();
        await setup(user);
        await account(user, "GCash", { startingBalance: 0 });
        const { sent, edits, bot } = fakeBot();
        try {
          const [laptop] = await withUser(user, (tx) => tx.insert(goals).values({ userId: user, name: "Laptop", target: 5_000_000, deadline: "2027-06-01" }).returning());
          await type(user, "add 500 to laptop", bot, { action: "fund", item: "Laptop", amount: "500" });
          expect(sent[0].text).toContain("Say which account it goes to");
          const before = (await entries(user)).length;
          await type(user, "add 500 to laptop from Bot test to GCash", bot, { action: "fund", item: "Laptop", amount: "500", account: "Bot test", toAccount: "GCash" });
          expect(sent[1].text).toMatch(new RegExp(`^Add money to goal Laptop ${money(50_000)}\nFrom: Bot test\nTo: GCash`));
          expect(await entries(user)).toHaveLength(before);
          await press(user, data(sent[1].markup, "Confirm"), bot);
          expect(edits[0].text).toContain(`Added ${money(50_000)} to Laptop`);
          expect(await entries(user)).toEqual(expect.arrayContaining([expect.objectContaining({ type: "transfer", amount: 50_000, setAsideGoalId: laptop.id })]));
          await press(user, data(edits[0].markup, "Undo"), bot);
          expect(edits[1].text).toBe("Undone.");
          expect(await entries(user)).toHaveLength(before);
        } finally {
          await cleanup(user);
        }
      });

      it("sets a budget limit from a card and Undo puts the old one back", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, edits, bot } = fakeBot();
        const limit = async () => (await withUser(user, (tx) => tx.select().from(budgetMonths).where(eq(budgetMonths.userId, user)))).map((row) => row.budget);
        try {
          await type(user, "set food to 5000", bot, { action: "limit", category: "Food", amount: "5000" });
          expect(sent[0].text).toBe(`Budget limit for Food, this month\nBefore: none\nAfter: ${money(500_000)}`);
          expect(buttons(sent[0].markup).map((button) => button.text)).toEqual(["Confirm", "Cancel"]);
          expect(await limit()).toEqual([]);
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(edits[0].text).toBe(`Limit set: Food ${money(500_000)}`);
          expect(await limit()).toEqual([500_000]);
          await type(user, "set food to 6000", bot, { action: "limit", category: "Food", amount: "6000" });
          expect(sent[1].text).toContain(`Before: ${money(500_000)}`);
          await press(user, data(sent[1].markup, "Confirm"), bot);
          expect(await limit()).toEqual([600_000]);
          await press(user, data(edits[1].markup, "Undo"), bot);
          expect(await limit()).toEqual([500_000]);
          await type(user, "remove the food limit", bot, { action: "limit", category: "Food", amount: "0" });
          expect(sent[2].text).toContain("After: none");
        } finally {
          await cleanup(user);
        }
      });

      it("adds and edits an account from cards, and removes one only after its name is typed", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, bot } = fakeBot();
        const maya = () => withUser(user, async (tx) => (await tx.select().from(accounts).where(eq(accounts.userId, user))).filter((row) => row.name.startsWith("Maya")));
        try {
          await type(user, "add an account Maya with 500", bot, { action: "account-add", item: "Maya", balance: "500" });
          expect(sent[0].text).toBe(`New account\nMaya · ${money(50_000)}`);
          expect(await maya()).toEqual([]);
          await press(user, data(sent[0].markup, "Confirm"), bot);
          expect(await maya()).toMatchObject([{ name: "Maya", startingBalance: 50_000, includeInNetWorth: true }]);
          await type(user, "rename Maya to Maya Savings, not in net worth, balance 900", bot, { action: "account-edit", item: "Maya", what: "Maya Savings", balance: "900", include: false });
          expect(sent[1].text).toBe(`Change this account\nBefore: Maya · ${money(50_000)}\nAfter: Maya Savings · ${money(90_000)} · not in net worth`);
          expect(await maya()).toMatchObject([{ name: "Maya" }]);
          await press(user, data(sent[1].markup, "Confirm"), bot);
          expect(await maya()).toMatchObject([{ name: "Maya Savings", startingBalance: 90_000, includeInNetWorth: false }]);
          await type(user, "set Maya balance to -5", bot, { action: "account-edit", item: "Maya Savings", balance: "-5" });
          expect(sent[2].text).toContain("never negative");

          await type(user, "remove Maya Savings", bot, { action: "account-remove", item: "Maya Savings" });
          expect(sent[3].text).toBe("Remove the account Maya Savings?\nType its name to confirm: Maya Savings");
          expect(buttons(sent[3].markup).map((button) => button.text)).toEqual(["Cancel"]);
          await type(user, "maya", bot, { action: "unknown" }); // not the name: it goes to the model, and nothing is removed
          expect(await maya()).toHaveLength(1);
          const calls = (await usage(user)).length;
          await handleUpdate(user, OWNER, message(next++, "maya savings"), bot);
          expect(sent.at(-1)!.text).toBe("Removed Maya Savings.");
          expect(await maya()).toEqual([]);
          expect((await usage(user)).length).toBe(calls); // the typed name cost no model call
        } finally {
          await cleanup(user);
        }
      });

      it("refuses to remove an account that entries use, and says why", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, bot } = fakeBot();
        try {
          await type(user, "remove Bot test", bot, { action: "account-remove", item: "Bot test" });
          await handleUpdate(user, OWNER, message(next++, "Bot test"), bot);
          expect(sent.at(-1)!.text).toBe("Not removed: Remove its entries in Activity first.");
          expect(await withUser(user, (tx) => tx.select().from(accounts).where(eq(accounts.name, "Bot test")))).toHaveLength(1);
        } finally {
          await cleanup(user);
        }
      });
    });

    describe("analysis", () => {
      const analyze: Intent = { action: "analyze", amount: null, type: null, what: null, category: null, account: null, toAccount: null, date: null, note: null, target: null, measure: null, period: null, item: null, balance: null, include: null };
      // A model that answers each call in turn: first the intent, then the analysis text.
      function inTurn(...answers: string[]) {
        const prompts: string[] = [];
        const model = new MockLanguageModelV4({
          doGenerate: async ({ prompt }) => {
            prompts.push(JSON.stringify(prompt));
            return {
              content: [{ type: "text", text: answers[prompts.length - 1] }],
              finishReason: { unified: "stop", raw: undefined },
              usage: { inputTokens: { total: 400, noCache: 400, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 60, text: 60, reasoning: undefined } },
              warnings: [],
            };
          },
        });
        return { model, prompts };
      }

      it("explains from the summary, with no entry text, and writes one bot-analysis row and no entry", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, bot } = fakeBot();
        const { model, prompts } = inTurn(JSON.stringify(analyze), "You spent ₱139.99 so far this month.");
        try {
          const before = (await entries(user)).length;
          await handleUpdate(user, OWNER, message(next++, "why am I overspending?"), bot, { model });
          expect(sent.map((reply) => reply.text)).toEqual(["You spent ₱139.99 so far this month."]);
          expect(prompts).toHaveLength(2);
          expect(prompts[1]).toContain("Spent by category this month");
          expect((await usage(user)).map((row) => row.feature).sort()).toEqual(["bot-analysis", "bot-intent"]);
          expect(await entries(user)).toHaveLength(before);
          expect(await drafts(user)).toHaveLength(0);
        } finally {
          await cleanup(user);
        }
      });

      it("sends the summary instead of a reply that quotes a figure it was not given", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, bot } = fakeBot();
        const { model } = inTurn(JSON.stringify(analyze), "You spent ₱9,999.00 on food.");
        try {
          await handleUpdate(user, OWNER, message(next++, "why am I overspending?"), bot, { model });
          expect(sent[0].text).toMatch(/^Today is \d{4}-\d{2}-\d{2}\.\nThis month so far: income /);
          expect(sent[0].text).not.toContain("9,999.00");
        } finally {
          await cleanup(user);
        }
      });

      it("stops at the daily limit without calling the model for the analysis", async () => {
        const user = randomUUID();
        await setup(user);
        const { sent, bot } = fakeBot();
        const { model, prompts } = inTurn(JSON.stringify(analyze), "never sent");
        try {
          await withUser(user, (tx) => tx.insert(aiUsage).values(Array.from({ length: analysisCalls }, () => ({ userId: user, model: "test", feature: "bot-analysis" }))));
          await handleUpdate(user, OWNER, message(next++, "why am I overspending?"), bot, { model });
          expect(prompts).toHaveLength(1); // only the intent call
          expect(sent[0].text).toMatch(new RegExp(`^Daily limit reached: ${analysisCalls} analyses`));
        } finally {
          await cleanup(user);
        }
      });
    });

    it("/cost lists today and this month by feature at list price, and leaves out older calls", async () => {
      const user = randomUUID();
      await setup(user);
      const { sent, bot } = fakeBot();
      try {
        await withUser(user, (tx) => tx.insert(aiUsage).values([
          { userId: user, model: "mistral/mistral-5-nano", feature: "bot-intent", inputTokens: 1_000, outputTokens: 100 },
          { userId: user, model: "mistral/mistral-5-nano", feature: "bot-intent", inputTokens: 1_000, outputTokens: 100 },
          { userId: user, model: "mistral/mistral-5-nano", feature: "import-extract", inputTokens: 500, outputTokens: 50 },
          { userId: user, model: "other/model", feature: "zzz", inputTokens: 10, outputTokens: 10 },
          { userId: user, model: "mistral/mistral-5-nano", feature: "bot-intent", inputTokens: 9_000_000, outputTokens: 0, createdAt: new Date(Date.now() - 40 * 86_400_000) },
        ]));
        await handleUpdate(user, OWNER, message(next++, "/cost"), bot);
        const block = (title: string) => [`${title}: $0.0003`, "bot-intent: 2 calls · 2,000 in · 200 out · $0.0003", "import-extract: 1 calls · 500 in · 50 out · $0.0001", "zzz: 1 calls · 10 in · 10 out · no price"].join("\n");
        expect(sent[0].text).toBe(`${block("Today")}\n\n${block("This month")}`);
        expect(await usage(user)).toHaveLength(5); // /cost makes no call and writes no row
      } finally {
        await cleanup(user);
      }
    });
  });

  it("/scan leaves a request for the script", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      await handleUpdate(user, OWNER, message(1, "/scan"), bot);
      expect(sent[0].text).toMatch(/^Scan requested/);
      expect((await withUser(user, (tx) => tx.select().from(settings).where(eq(settings.userId, user))))[0].scanRequestedAt).not.toBeNull();
    } finally {
      await cleanup(user);
    }
  });

  it("says nothing at night when nothing is pending and net worth holds", async () => {
    const user = randomUUID();
    await setup(user);
    await withUser(user, (tx) => tx.delete(pendingImports).where(eq(pendingImports.userId, user)));
    const { sent, bot } = fakeBot();
    try {
      await sendNightly(user, OWNER, bot, new Date("2026-12-22T15:00:00Z"));
      expect(sent).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });
});

describe("runText", () => {
  const run = { newCount: 2, alreadyCount: 5, failedCount: 0 };
  it("gives the counts only when I asked for the scan", () => {
    expect(runText({ ...run, requested: true })).toBe("2 new, 5 already saved");
    expect(runText(run)).toBeUndefined();
  });
  it("always reports an error, with the counts when requested", () => {
    expect(runText({ ...run, error: "Gmail 401" })).toBe("Scan failed: Gmail 401");
    expect(runText({ ...run, failedCount: 1, error: "Gmail 401", requested: true })).toBe("Scan failed: Gmail 401\n2 new, 5 already saved, 1 failed");
  });
});

// The real model reading pay, goal, limit and account messages against a small set of names. Off by default: it needs AI_GATEWAY_API_KEY and the free tier allows 5 calls a minute.
describe.skipIf(!process.env.LIVE_MANAGE)("pay and manage messages with the real model", () => {
  const context = ["Today is 2026-12-24.", "Accounts: BPI, GCash, Cash.", "Expense categories: Food, Transport. Income categories: Salary.", "Bills: Meralco, Water. Debts: Loan, Ana (owed to you). Installments: Phone. Goals: Laptop.", "Pending rows:\nnone", "Recent entries:\nnone", "Open card: none"].join("\n");
  const cases: [string, Partial<Intent>][] = [
    ["pay Meralco", { action: "pay", item: "Meralco" }],
    ["paid the water bill 450 from gcash", { action: "pay", item: "Water", account: "GCash" }],
    ["pay my phone installment", { action: "pay", item: "Phone" }],
    ["Ana paid me 500 in cash", { action: "pay", item: "Ana", account: "Cash" }],
    ["add 1000 to laptop from bpi to gcash", { action: "fund", item: "Laptop", account: "BPI", toAccount: "GCash" }],
    ["set food budget to 6000", { action: "limit", category: "Food", amount: "6000" }],
    ["remove the transport limit", { action: "limit", category: "Transport", amount: "0" }],
    ["add an account called Maya with 500", { action: "account-add", item: "Maya", balance: "500" }],
    ["rename gcash to GCash Main and take it out of net worth", { action: "account-edit", item: "GCash", what: "GCash Main", include: false }],
    ["delete the cash account", { action: "account-remove", item: "Cash" }],
  ];
  it.each(cases)("reads %s", { timeout: 90_000 }, async (text, expected) => {
    const { readIntent } = await import("./bot-intent");
    const { intent } = await readIntent(text, context);
    console.log(text, "=>", JSON.stringify(intent));
    expect(intent).toMatchObject(Object.fromEntries(Object.entries(expected).map(([key, value]) => [key, typeof value === "string" ? expect.stringMatching(new RegExp(value, "i")) : value])));
    await new Promise((resolve) => setTimeout(resolve, 13_000)); // 5 requests a minute on the free tier
  });
});
