import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, categories, pendingImports, settings, telegramUpdates, transactions } from "../db/schema";
import { withUser } from "./db";
import { formatMoney } from "./money";
import type { Markup } from "./telegram";
import { handleUpdate, runText, sendNightly, weekText } from "./telegram-bot";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const OWNER = 6321405271;
const money = (centavos: number) => formatMoney(centavos, "PHP");
const message = (id: number, text: string, from = OWNER) => ({ update_id: id, message: { text, from: { id: from }, chat: { id: from } } });
const tap = (id: number, data: string, from = OWNER) => ({ update_id: id, callback_query: { id: `cb${id}`, data, from: { id: from }, message: { message_id: 5, text: "card", chat: { id: from } } } });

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
      await tx.delete(transactions).where(eq(transactions.userId, userId));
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

  it("builds the three replies from the database", async () => {
    const user = randomUUID();
    await setup(user);
    const { sent, bot } = fakeBot();
    try {
      for (const [n, text] of ["Accounts", "Pending", "This week", "hello"].entries()) await handleUpdate(user, OWNER, message(n + 1, text), bot);
      const texts = sent.map((reply) => reply.text);
      expect(texts[0]).toContain(`Bot test: ${money(500_000 + 10_000 - 4_000 - 9_999)}`);
      expect(texts[0]).toContain(`Net worth: ${money(496_001)}`);
      expect(texts[0]).toContain(`Set aside: ${money(0)}`);
      expect(texts.slice(1, 3)).toEqual([expect.stringContaining("−₱10.00"), expect.stringContaining("−₱10.00")]); // the two pending cards
      expect(texts[3]).toMatch(/^This week, /);
      expect(texts[4]).toBe("Use the buttons below: Accounts, Pending or This week.");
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
