import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, pendingImports, settings, telegramUpdates, transactions } from "../db/schema";
import { withUser } from "./db";
import { formatMoney } from "./money";
import { handleUpdate, weekText } from "./telegram-bot";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const OWNER = 6321405271;
const money = (centavos: number) => formatMoney(centavos, "PHP");
const message = (id: number, text: string, from = OWNER) => ({ update_id: id, message: { text, from: { id: from }, chat: { id: from } } });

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
    await withUser(userId, (tx) => tx.insert(pendingImports).values([1, 2].map((n) => ({ userId, source: "paste" as const, accountId: account.id, amount: 1_000, direction: "out" as const, date: "2026-12-22", originalText: "t", externalId: null, reference: `R${n}` }))));
    return account;
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(telegramUpdates).where(eq(telegramUpdates.userId, userId));
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
      await tx.delete(settings).where(eq(settings.userId, userId));
    });
  const saved = (userId: string) => withUser(userId, (tx) => tx.select().from(telegramUpdates));

  it("gives a stranger no reply and writes nothing", async () => {
    const user = randomUUID();
    await setup(user);
    const sent: string[] = [];
    try {
      expect(await handleUpdate(user, OWNER, message(1, "Accounts", 111), async (_, text) => void sent.push(text))).toBe("stranger");
      expect(await handleUpdate(user, OWNER, { update_id: 2 }, async (_, text) => void sent.push(text))).toBe("ignored");
      expect(sent).toEqual([]);
      expect(await saved(user)).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });

  it("answers the owner once and ignores the same update id", async () => {
    const user = randomUUID();
    await setup(user);
    const sent: string[] = [];
    const send = async (_: number, text: string) => void sent.push(text);
    try {
      expect(await handleUpdate(user, OWNER, message(7, "Pending"), send)).toBe("replied");
      expect(await handleUpdate(user, OWNER, message(7, "Pending"), send)).toBe("repeat");
      expect(sent).toHaveLength(1);
      expect(await saved(user)).toHaveLength(1);
    } finally {
      await cleanup(user);
    }
  });

  it("builds the three replies from the database", async () => {
    const user = randomUUID();
    await setup(user);
    const sent: string[] = [];
    const send = async (_: number, text: string) => void sent.push(text);
    try {
      await handleUpdate(user, OWNER, message(1, "Accounts"), send);
      await handleUpdate(user, OWNER, message(2, "Pending"), send);
      await handleUpdate(user, OWNER, message(3, "This week"), send);
      await handleUpdate(user, OWNER, message(4, "hello"), send);
      expect(sent[0]).toContain(`Bot test: ${money(500_000 + 10_000 - 4_000 - 9_999)}`);
      expect(sent[0]).toContain(`Net worth: ${money(496_001)}`);
      expect(sent[0]).toContain(`Set aside: ${money(0)}`);
      expect(sent[1]).toBe("2 waiting to be confirmed. Open Pending in the app to confirm them.");
      expect(sent[2]).toMatch(/^This week, /);
      expect(sent[3]).toBe("Use the buttons below: Accounts, Pending or This week.");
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
});
