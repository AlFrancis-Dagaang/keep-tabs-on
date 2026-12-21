import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, pendingImports, settings, transactions } from "../db/schema";
import { loadBalances } from "./balances";
import { withUser } from "./db";
import { claimPending, claimScan, pendingNote, referenceSaved, requestScan, summaryLine } from "./pending";
import { monthTotals, netWorth, outsideNetWorth } from "./money";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const row = (userId: string, accountId: string, externalId: string | null) =>
  ({ userId, source: "gmail", accountId, amount: 84_000, direction: "out", date: "2026-12-17", originalText: "text", externalId }) as const;

describe("pendingNote", () => {
  it("joins the title, detail and reference that exist", () => {
    expect(pendingNote({ summaryTitle: "GoTyme", summaryDetail: "InstaPay transfer", reference: "739763" })).toBe("GoTyme · InstaPay transfer · ref 739763");
    expect(pendingNote({ summaryTitle: "GoTyme", summaryDetail: null, reference: "739763" })).toBe("GoTyme · ref 739763");
    expect(pendingNote({ summaryTitle: null, summaryDetail: "InstaPay transfer", reference: null })).toBe("InstaPay transfer");
  });

  it("is empty with nothing, and cut to 200 characters", () => {
    expect(pendingNote({ summaryTitle: null, summaryDetail: null, reference: null })).toBe("");
    expect(pendingNote({ summaryTitle: "T".repeat(60), summaryDetail: "D".repeat(80), reference: "R".repeat(100) })).toHaveLength(200);
  });
});

describe("summaryLine", () => {
  it("keeps short text as it is", () => {
    expect(summaryLine("You paid 5")).toBe("You paid 5");
  });

  it("cuts long text at 120 characters with an ellipsis", () => {
    expect(summaryLine("x".repeat(300))).toBe(`${"x".repeat(120)}…`);
  });

  it("collapses newlines and runs of spaces", () => {
    expect(summaryLine("  Hi\n\nJuan,\r\n  you   paid ")).toBe("Hi Juan, you paid");
  });
});

// Runs against the dev database as app_user, like rls.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("pending imports", () => {
  async function setup(userId: string) {
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Pending test", startingBalance: 500_000 }).returning());
    await withUser(userId, (tx) => tx.insert(transactions).values({ userId, type: "expense", amount: 20_000, date: "2026-12-10", accountId: account.id }));
    return account;
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId)); // cascades to its pending rows
    });

  it("changes no balance, net worth or monthly total", async () => {
    const user = randomUUID();
    const account = await setup(user);
    const figures = () =>
      withUser(user, async (tx) => {
        const { accounts: list, entries } = await loadBalances(tx, user);
        return { balances: list.map((a) => a.balance), netWorth: netWorth(list), month: monthTotals("2026-12-01", entries, outsideNetWorth(list)) };
      });
    try {
      const before = await figures();
      await withUser(user, (tx) => tx.insert(pendingImports).values(row(user, account.id, null)));
      expect(await figures()).toEqual(before);
      expect(before.balances).toEqual([480_000]);
    } finally {
      await cleanup(user);
    }
  });

  it("allows many rows without an external id, refuses the same id twice, and lets another user reuse it", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const accountA = await setup(a);
    const accountB = await setup(b);
    try {
      await withUser(a, (tx) => tx.insert(pendingImports).values([row(a, accountA.id, null), row(a, accountA.id, null)]));
      await withUser(a, (tx) => tx.insert(pendingImports).values(row(a, accountA.id, "gmail-1")));
      await expect(withUser(a, (tx) => tx.insert(pendingImports).values(row(a, accountA.id, "gmail-1")))).rejects.toThrow();
      await withUser(b, (tx) => tx.insert(pendingImports).values(row(b, accountB.id, "gmail-1")));
    } finally {
      await cleanup(a);
      await cleanup(b);
    }
  });

  it("does not stop an account with pending rows from being deleted, and removes them with it", async () => {
    const user = randomUUID();
    const [account] = await withUser(user, (tx) => tx.insert(accounts).values({ userId: user, name: "Pending test" }).returning());
    await withUser(user, (tx) => tx.insert(pendingImports).values(row(user, account.id, null)));
    await withUser(user, (tx) => tx.delete(accounts).where(eq(accounts.id, account.id)));
    expect(await withUser(user, (tx) => tx.select().from(pendingImports))).toEqual([]);
  });

  it("claims a row once, and only a pending one", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const accountA = await setup(a);
    await setup(b);
    try {
      const [one, two, other] = await withUser(a, (tx) => tx.insert(pendingImports).values([row(a, accountA.id, null), row(a, accountA.id, null), row(a, accountA.id, null)]).returning({ id: pendingImports.id }));
      expect(await withUser(a, (tx) => claimPending(tx, a, one.id, "skipped"))).toBe(true);
      expect(await withUser(a, (tx) => claimPending(tx, a, one.id, "skipped"))).toBe(false);
      expect(await withUser(a, (tx) => claimPending(tx, a, one.id, "confirmed"))).toBe(false);
      const [entry] = await withUser(a, (tx) => tx.select({ id: transactions.id }).from(transactions));
      expect(await withUser(a, (tx) => claimPending(tx, a, two.id, "confirmed", entry.id))).toBe(true);
      expect(await withUser(a, (tx) => claimPending(tx, a, two.id, "skipped"))).toBe(false);
      const [saved] = await withUser(a, (tx) => tx.select().from(pendingImports).where(eq(pendingImports.id, two.id)));
      expect(saved).toMatchObject({ status: "confirmed", entryId: entry.id });
      // Another user cannot claim it, even naming their own id.
      expect(await withUser(b, (tx) => claimPending(tx, b, other.id, "skipped"))).toBe(false);
      expect(await withUser(b, (tx) => claimPending(tx, a, other.id, "skipped"))).toBe(false);
      expect(await withUser(a, (tx) => claimPending(tx, a, other.id, "skipped"))).toBe(true);
    } finally {
      await cleanup(a);
      await cleanup(b);
    }
  });

  it("finds a reference in the same account in any status, not in another account or for another user", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const accountA = await setup(a);
    const accountA2 = await setup(a);
    await setup(b);
    try {
      const [saved] = await withUser(a, (tx) => tx.insert(pendingImports).values({ ...row(a, accountA.id, null), reference: "REF1" }).returning({ id: pendingImports.id }));
      expect(await withUser(a, (tx) => referenceSaved(tx, a, accountA.id, "REF1"))).toBe(true);
      await withUser(a, (tx) => claimPending(tx, a, saved.id, "skipped"));
      expect(await withUser(a, (tx) => referenceSaved(tx, a, accountA.id, "REF1"))).toBe(true);
      expect(await withUser(a, (tx) => referenceSaved(tx, a, accountA2.id, "REF1"))).toBe(false);
      expect(await withUser(a, (tx) => referenceSaved(tx, a, accountA.id, "REF2"))).toBe(false);
      expect(await withUser(b, (tx) => referenceSaved(tx, b, accountA.id, "REF1"))).toBe(false);
    } finally {
      await cleanup(a);
      await cleanup(b);
    }
  });
});

describe.skipIf(!process.env.DATABASE_URL)("Scan now request", () => {
  const start = async () => {
    const user = randomUUID();
    await withUser(user, (tx) => tx.insert(settings).values({ userId: user }));
    return user;
  };
  const stop = (user: string) => withUser(user, (tx) => tx.delete(settings).where(eq(settings.userId, user)));
  const stamp = (user: string) => withUser(user, async (tx) => (await tx.select().from(settings).where(eq(settings.userId, user)))[0].scanRequestedAt);

  it("is claimed once, then not again", async () => {
    const user = await start();
    try {
      expect(await withUser(user, (tx) => claimScan(tx, user))).toBe(false); // nothing requested
      await withUser(user, (tx) => requestScan(tx, user));
      expect(await withUser(user, (tx) => claimScan(tx, user))).toBe(true);
      expect(await withUser(user, (tx) => claimScan(tx, user))).toBe(false);
    } finally {
      await stop(user);
    }
  });

  it("gives one true when two claims run at the same instant", async () => {
    const user = await start();
    try {
      await withUser(user, (tx) => requestScan(tx, user));
      const claims = await Promise.all([1, 2, 3].map(() => withUser(user, (tx) => claimScan(tx, user))));
      expect(claims.filter(Boolean)).toHaveLength(1);
    } finally {
      await stop(user);
    }
  });

  it("keeps the first request when pressed again, and allows a new one after a claim", async () => {
    const user = await start();
    try {
      await withUser(user, (tx) => requestScan(tx, user));
      const first = await stamp(user);
      await withUser(user, (tx) => requestScan(tx, user));
      expect(await stamp(user)).toEqual(first);
      await withUser(user, (tx) => claimScan(tx, user));
      await withUser(user, (tx) => requestScan(tx, user));
      expect(await withUser(user, (tx) => claimScan(tx, user))).toBe(true);
    } finally {
      await stop(user);
    }
  });
});
