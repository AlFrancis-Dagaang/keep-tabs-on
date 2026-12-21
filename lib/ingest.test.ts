import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { accounts, aiUsage, pendingImports } from "../db/schema";
import { withUser } from "./db";
import { ingestEmail } from "./ingest";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// A model that answers with the given fields, counting its calls.
function model(fields: object = {}) {
  let calls = 0;
  const mock = new MockLanguageModelV4({
    doGenerate: async () => {
      calls++;
      return {
        content: [{ type: "text", text: JSON.stringify({ isTransaction: true, amount: "840.00", direction: "out", date: "2026-12-17", reference: "R1", title: "Jollibee", detail: "MariCard debit", ...fields }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 600, noCache: 600, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 40, text: 40, reasoning: undefined } },
        warnings: [],
      };
    },
  });
  return { mock, calls: () => calls };
}

const mail = (id: string, over: object = {}) => ({ id, from: "BPI <Alerts@Bank.com>", receivedAt: "2026-12-17T16:30:00Z", text: "You paid", ...over });

// Runs against the dev database as app_user, like pending.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("ingestEmail", () => {
  const addAccount = (userId: string, sender: string | null) =>
    withUser(userId, async (tx) => (await tx.insert(accounts).values({ userId, name: "Ingest test", sender }).returning())[0]);
  const rows = (userId: string) => withUser(userId, (tx) => tx.select().from(pendingImports));
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(aiUsage).where(eq(aiUsage.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
    });

  it("saves a pending row for the account whose sender matches, with the Manila date fallback, then skips the same id without calling the model", async () => {
    const user = randomUUID();
    const account = await addAccount(user, "alerts@bank.com");
    const m = model({ date: null });
    try {
      expect(await ingestEmail(user, mail("g1"), { model: m.mock })).toBe("saved");
      expect(await rows(user)).toMatchObject([{ source: "gmail", externalId: "g1", accountId: account.id, amount: 84_000, direction: "out", date: "2026-12-18", reference: "R1", summaryTitle: "Jollibee", summaryDetail: "MariCard debit", status: "pending" }]);
      expect(await ingestEmail(user, mail("g1"), { model: m.mock })).toBe("already-saved");
      expect(m.calls()).toBe(1);
    } finally {
      await cleanup(user);
    }
  });

  it("stores null for the summary when the model gives neither", async () => {
    const user = randomUUID();
    await addAccount(user, "alerts@bank.com");
    try {
      expect(await ingestEmail(user, mail("g1"), { model: model({ title: null, detail: null }).mock })).toBe("saved");
      expect(await rows(user)).toMatchObject([{ summaryTitle: null, summaryDetail: null }]);
    } finally {
      await cleanup(user);
    }
  });

  it("accepts a bare address and refuses a reference already in that account", async () => {
    const user = randomUUID();
    await addAccount(user, "alerts@bank.com");
    const m = model();
    try {
      expect(await ingestEmail(user, mail("g1", { from: "alerts@bank.com" }), { model: m.mock })).toBe("saved");
      expect(await ingestEmail(user, mail("g2"), { model: m.mock })).toBe("duplicate-reference");
      expect(await rows(user)).toHaveLength(1);
    } finally {
      await cleanup(user);
    }
  });

  it("writes nothing and calls no model when no account, or two accounts, list the sender", async () => {
    const user = randomUUID();
    await addAccount(user, "other@bank.com");
    const m = model();
    try {
      expect(await ingestEmail(user, mail("g1"), { model: m.mock })).toBe("no-account");
      await addAccount(user, "alerts@bank.com");
      await addAccount(user, "Alerts@bank.com");
      expect(await ingestEmail(user, mail("g2"), { model: m.mock })).toBe("shared-sender");
      expect(m.calls()).toBe(0);
      expect(await rows(user)).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });

  it("returns the model's verdict for a non-payment and still records the usage", async () => {
    const user = randomUUID();
    await addAccount(user, "alerts@bank.com");
    try {
      expect(await ingestEmail(user, mail("g1"), { model: model({ isTransaction: false }).mock })).toBe("not-a-payment");
      expect(await ingestEmail(user, mail("g2"), { model: model({ amount: null }).mock })).toBe("unreadable");
      expect(await rows(user)).toEqual([]);
      expect(await withUser(user, (tx) => tx.select().from(aiUsage))).toHaveLength(2);
    } finally {
      await cleanup(user);
    }
  });

  it("truncates a long email to 4000 characters, and writes ai_usage", async () => {
    const user = randomUUID();
    await addAccount(user, "alerts@bank.com");
    try {
      expect(await ingestEmail(user, mail("g1", { text: "x".repeat(9000) }), { model: model().mock })).toBe("saved");
      expect((await rows(user))[0].originalText).toHaveLength(4000);
      expect(await withUser(user, (tx) => tx.select().from(aiUsage))).toMatchObject([{ feature: "import-extract", inputTokens: 600, outputTokens: 40 }]);
    } finally {
      await cleanup(user);
    }
  });

  it("leaves one row when two ingests of one id overlap, and never shows another user's rows", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    await addAccount(a, "alerts@bank.com");
    await addAccount(b, "alerts@bank.com");
    try {
      // No reference, so only the unique (user, external id) can stop the second one.
      const none = () => ({ model: model({ reference: null }).mock });
      const both = await Promise.all([ingestEmail(a, mail("g1"), none()), ingestEmail(a, mail("g1"), none())]);
      expect(both.sort()).toEqual(["already-saved", "saved"]);
      expect(await rows(a)).toHaveLength(1);
      expect(await rows(b)).toEqual([]);
      expect(await ingestEmail(b, mail("g1"), { model: model().mock })).toBe("saved"); // the same Gmail id is free for another user
    } finally {
      await cleanup(a);
      await cleanup(b);
    }
  });
});
