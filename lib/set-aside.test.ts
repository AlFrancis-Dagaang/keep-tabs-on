import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { and, eq, gt, sql, sum } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { accounts, bills, debts, goals, installments, transactions } from "../db/schema";
import { withUser } from "./db";
import { billSetAside, debtSetAside, goalSetAside, groupByAccount, installmentSetAside, loadSetAsideRows, reduceParts, totalsByAccount } from "./set-aside";

vi.mock("@/lib/auth/server", () => ({ getUserId: async () => currentUser }));
vi.mock("@/lib/settings", () => ({ getMoney: async () => String }));
vi.mock("next/cache", () => ({ refresh: () => {} }));

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

let currentUser = "";
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day);

// Runs against the dev database as app_user, like rls.test.ts.
describe.skipIf(!process.env.DATABASE_URL)("set aside", () => {
  async function setup(userId: string) {
    return withUser(userId, async (tx) => {
      const [from] = await tx.insert(accounts).values({ userId, name: "Set aside test", startingBalance: 1_000_000 }).returning();
      const [holding] = await tx.insert(accounts).values({ userId, name: "Set aside holding" }).returning();
      const [bill] = await tx.insert(bills).values({ userId, name: "Rent", amount: 1_000_000, nextDueDate: "2026-12-01", dueDay: 1, repeat: "monthly", cycleStart: ago(1) }).returning();
      return { from, holding, bill };
    });
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(goals).where(eq(goals.userId, userId));
      await tx.delete(debts).where(eq(debts.userId, userId));
      await tx.delete(bills).where(eq(bills.userId, userId));
      await tx.delete(installments).where(eq(installments.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
    });
  const transfer = (userId: string, from: string, to: string, extra: Partial<typeof transactions.$inferInsert>) =>
    ({ userId, type: "transfer" as const, amount: 300_000, date: "2026-11-17", accountId: from, toAccountId: to, ...extra });

  it("counts a bill's transfers this cycle without touching what's paid", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      await withUser(userId, async (tx) => {
        await tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id }),
          transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id, amount: 100_000, createdAt: ago(5) }), // before the cycle: not counted
          { userId, type: "expense", amount: 200_000, date: "2026-11-17", accountId: s.from.id, billId: s.bill.id, payee: "Rent" },
        ]);
      });
      const [row] = await withUser(userId, (tx) =>
        tx.select({ setAside: billSetAside, paid: sum(transactions.amount).mapWith(Number) }).from(bills)
          .leftJoin(transactions, and(eq(transactions.billId, bills.id), gt(transactions.createdAt, bills.cycleStart)))
          .where(eq(bills.id, s.bill.id)).groupBy(bills.id),
      );
      expect(row).toEqual({ setAside: 300_000, paid: 200_000 });
    } finally {
      await cleanup(userId);
    }
  });

  it("counts an installment's transfers since its last payment", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const [inst] = await withUser(userId, (tx) =>
        tx.insert(installments).values({ userId, name: "Phone", monthlyAmount: 300_000, months: 6, dueDay: 1, nextDueDate: "2026-12-01", accountId: s.from.id }).returning(),
      );
      await withUser(userId, (tx) =>
        tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideInstallmentId: inst.id, amount: 100_000, createdAt: ago(3) }),
          { userId, type: "expense", amount: 300_000, date: "2026-11-15", accountId: s.from.id, installmentId: inst.id, payee: "Phone", createdAt: ago(2) },
          transfer(userId, s.from.id, s.holding.id, { setAsideInstallmentId: inst.id, amount: 150_000 }),
        ]),
      );
      const [row] = await withUser(userId, (tx) => tx.select({ setAside: installmentSetAside }).from(installments).where(eq(installments.id, inst.id)));
      expect(row.setAside).toBe(150_000);
    } finally {
      await cleanup(userId);
    }
  });

  it("sums everything linked to a debt or a goal, not reduced by payments", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const [debt] = await withUser(userId, (tx) => tx.insert(debts).values({ userId, name: "Loan", total: 2_000_000, deadline: "2027-01-01" }).returning());
      const [goal] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Trip", target: 2_000_000, deadline: "2027-01-01", accountId: s.holding.id }).returning());
      await withUser(userId, (tx) =>
        tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: debt.id, createdAt: ago(40) }),
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: debt.id, amount: 200_000 }),
          { userId, type: "expense", amount: 100_000, date: "2026-11-17", accountId: s.from.id, debtId: debt.id, payee: "Loan" },
          transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: goal.id, amount: 400_000 }),
        ]),
      );
      const [d] = await withUser(userId, (tx) => tx.select({ setAside: debtSetAside }).from(debts).where(eq(debts.id, debt.id)));
      const [g] = await withUser(userId, (tx) => tx.select({ setAside: goalSetAside }).from(goals).where(eq(goals.id, goal.id)));
      expect([d.setAside, g.setAside]).toEqual([500_000, 400_000]);
    } finally {
      await cleanup(userId);
    }
  });

  it("splits an item's set-aside by the account it went to, and the parts always add up to its figure", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const other = (await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Other" }).returning()))[0];
      const [debt] = await withUser(userId, (tx) => tx.insert(debts).values({ userId, name: "Loan", total: 900_000, setAsideBefore: 20_000, deadline: "2027-01-01" }).returning());
      await withUser(userId, (tx) => tx.update(bills).set({ setAsideBefore: 50_000, setAsideBeforeAccountId: other.id }).where(eq(bills.id, s.bill.id)));
      await withUser(userId, (tx) =>
        tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id, amount: 300_000 }),
          transfer(userId, s.from.id, other.id, { setAsideBillId: s.bill.id, amount: 100_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: debt.id, amount: 70_000 }),
        ]),
      );
      const { rows, total } = await withUser(userId, (tx) => loadSetAsideRows(tx, userId));
      for (const row of rows) expect(row.parts.reduce((sum, part) => sum + part.amount, 0)).toBe(row.setAside);
      const bill = rows.find((row) => row.kind === "bill")!;
      expect(bill.parts).toEqual(expect.arrayContaining([{ accountId: s.holding.id, amount: 300_000 }, { accountId: other.id, amount: 150_000 }]));
      expect(rows.find((row) => row.kind === "debt")!.parts).toEqual(expect.arrayContaining([{ accountId: s.holding.id, amount: 70_000 }, { accountId: null, amount: 20_000 }]));
      expect([...totalsByAccount(rows).values()].reduce((sum, amount) => sum + amount, 0)).toBe(total);
    } finally {
      await cleanup(userId);
    }
  });

  it("lists what is set aside, biggest first, with the Total and each row's status", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const [debt] = await withUser(userId, (tx) => tx.insert(debts).values({ userId, name: "Loan", total: 140_000, setAsideBefore: 20_000, deadline: "2027-01-01" }).returning());
      const [goal] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Trip", target: 250_000, deadline: "2027-01-01", accountId: s.holding.id }).returning());
      await withUser(userId, (tx) => tx.insert(debts).values({ userId, name: "Lent", direction: "owed", total: 50_000, setAsideBefore: 50_000, deadline: "2027-01-01" }));
      const [empty] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Nothing", target: 100, deadline: "2027-01-01", accountId: s.holding.id }).returning());
      const [inst] = await withUser(userId, (tx) =>
        tx.insert(installments).values({ userId, name: "Phone", monthlyAmount: 195_792, months: 6, dueDay: 1, nextDueDate: "2026-12-01", accountId: s.from.id }).returning(),
      );
      await withUser(userId, (tx) =>
        tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id, amount: 1_100_000 }), // over the bill: still ready
          transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: goal.id, amount: 250_000 }), // equal to the target: ready
          transfer(userId, s.from.id, s.holding.id, { setAsideInstallmentId: inst.id, amount: 100_000 }), // under
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: debt.id, amount: 70_000 }), // 70,000 + 20,000 before tracking, under
        ]),
      );
      const { rows, total } = await withUser(userId, (tx) => loadSetAsideRows(tx, userId));
      expect(rows.map(({ kind, setAside, outOf, ready, toGo, full }) => ({ kind, setAside, outOf, ready, toGo, full }))).toEqual([
        { kind: "bill", setAside: 1_100_000, outOf: 1_000_000, ready: true, toGo: 0, full: false },
        { kind: "goal", setAside: 250_000, outOf: 250_000, ready: true, toGo: 0, full: true },
        { kind: "installment", setAside: 100_000, outOf: 195_792, ready: false, toGo: 95_792, full: false },
        { kind: "debt", setAside: 90_000, outOf: 140_000, ready: false, toGo: 50_000, full: false },
        { kind: "debt", setAside: 50_000, outOf: 50_000, ready: true, toGo: 0, full: true }, // owed to you: "Full", not "Ready to pay"
      ]);
      expect(rows.some((row) => row.id === empty.id)).toBe(false);
      expect(total).toBe(1_590_000); // Out of is never summed
      const [g] = await withUser(userId, (tx) => tx.select({ setAside: goalSetAside }).from(goals).where(eq(goals.id, goal.id)));
      expect(rows.find((row) => row.id === goal.id)?.setAside).toBe(g.setAside);
    } finally {
      await cleanup(userId);
    }
  });

  it("allows one link, on a transfer only", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const [inst] = await withUser(userId, (tx) =>
        tx.insert(installments).values({ userId, name: "Phone", monthlyAmount: 100, months: 2, dueDay: 1, nextDueDate: "2026-12-01", accountId: s.from.id }).returning(),
      );
      await expect(withUser(userId, (tx) =>
        tx.insert(transactions).values({ userId, type: "income", amount: 100, date: "2026-11-17", accountId: s.from.id, setAsideBillId: s.bill.id }),
      )).rejects.toThrow();
      await expect(withUser(userId, (tx) =>
        tx.insert(transactions).values(transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id, setAsideInstallmentId: inst.id })),
      )).rejects.toThrow();
    } finally {
      await cleanup(userId);
    }
  });

  it("clears the link and keeps the transfer when the bill is deleted", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      await withUser(userId, (tx) => tx.insert(transactions).values(transfer(userId, s.from.id, s.holding.id, { setAsideBillId: s.bill.id })));
      await withUser(userId, (tx) => tx.delete(bills).where(eq(bills.id, s.bill.id)));
      const rows = await withUser(userId, (tx) => tx.select().from(transactions));
      expect(rows).toEqual([expect.objectContaining({ type: "transfer", amount: 300_000, setAsideBillId: null })]);
    } finally {
      await cleanup(userId);
    }
  });

  it("refuses another user's item, and saves your own", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const [sa, sb] = [await setup(a), await setup(b)];
    const { saveEntry } = await import("../app/(app)/activity/actions");
    const form = (from: string, to: string, setAside: string) => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ type: "transfer", accountId: from, toAccountId: to, amount: "10", date: "2026-11-17", setAside })) data.set(key, value);
      return data;
    };
    try {
      currentUser = a;
      const refused = await saveEntry({}, form(sa.from.id, sa.holding.id, `bill:${sb.bill.id}`));
      expect(refused.errors?.setAside).toBeTruthy();
      expect(await withUser(a, (tx) => tx.select().from(transactions))).toEqual([]);

      const saved = await saveEntry({}, form(sa.from.id, sa.holding.id, `bill:${sa.bill.id}`));
      expect(saved.ok).toBe(true);
      expect(await withUser(a, (tx) => tx.select().from(transactions))).toEqual([expect.objectContaining({ setAsideBillId: sa.bill.id, billId: null })]);
    } finally {
      await Promise.all([cleanup(a), cleanup(b)]);
    }
  });
  it("leaves out paid-off, completed and done items, and takes payments off a partly paid debt", async () => {
    const userId = randomUUID();
    const s = await setup(userId);
    try {
      const mk = (name: string, extra: Partial<typeof debts.$inferInsert> = {}) =>
        withUser(userId, async (tx) => (await tx.insert(debts).values({ userId, name, total: 500_000, deadline: "2027-01-01", ...extra }).returning())[0]);
      const paidOff = await mk("Paid off");
      const partly = await mk("Partly");
      const overpaid = await mk("Mostly paid");
      const [doneGoal] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Done goal", target: 100_000, deadline: "2027-01-01", doneAt: new Date() }).returning());
      const [open] = await withUser(userId, (tx) => tx.insert(installments).values({ userId, name: "Running", monthlyAmount: 100_000, months: 3, dueDay: 1, nextDueDate: "2027-01-01" }).returning());
      const [finished] = await withUser(userId, (tx) => tx.insert(installments).values({ userId, name: "Finished", monthlyAmount: 100_000, months: 2, paidBefore: 1, dueDay: 1, nextDueDate: "2027-01-01" }).returning());
      const pay = (debtId: string, amount: number) => ({ userId, type: "expense" as const, amount, date: "2026-11-17", accountId: s.from.id, debtId, payee: "Loan" });
      const inserted = await withUser(userId, (tx) =>
        tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: paidOff.id, amount: 500_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: partly.id, amount: 300_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: overpaid.id, amount: 100_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: doneGoal.id, amount: 100_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideInstallmentId: open.id, amount: 50_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideInstallmentId: finished.id, amount: 50_000 }),
          pay(partly.id, 120_000),
          pay(overpaid.id, 250_000), // more paid than set aside: 0, left out
          pay(paidOff.id, 500_000),
          { userId, type: "expense" as const, amount: 100_000, date: "2026-11-18", accountId: s.from.id, installmentId: finished.id, payee: "Finished" },
        ]).returning(),
      );
      const load = async () => (await withUser(userId, (tx) => loadSetAsideRows(tx, userId)));
      const { rows, total } = await load();
      expect(rows.map((r) => [r.name, r.setAside])).toEqual([["Partly", 180_000], ["Running", 50_000]]);
      expect(total).toBe(230_000);
      // Removing a payment puts the figure back; the transfer itself stays.
      await withUser(userId, (tx) => tx.delete(transactions).where(eq(transactions.id, inserted[6].id))); // Partly's 120,000 payment
      expect((await load()).rows.map((r) => [r.name, r.setAside])).toEqual([["Partly", 300_000], ["Running", 50_000]]);
    } finally {
      await cleanup(userId);
    }
  });

  describe("set aside before tracking", () => {
    it("adds to a goal's and a debt's linked transfers without touching Paid", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      try {
        const [debt] = await withUser(userId, (tx) => tx.insert(debts).values({ userId, name: "Loan", total: 2_000_000, deadline: "2027-01-01", paidBefore: 100_000, setAsideBefore: 200_000 }).returning());
        const [goal] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Trip", target: 2_500_000, deadline: "2027-01-01", setAsideBefore: 1_500_000 }).returning());
        await withUser(userId, (tx) =>
          tx.insert(transactions).values([
            transfer(userId, s.from.id, s.holding.id, { setAsideDebtId: debt.id, amount: 700_000 }),
            transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: goal.id, amount: 1_000_000 }),
          ]),
        );
        const [d] = await withUser(userId, (tx) =>
          tx.select({ setAside: debtSetAside, paid: sql<number>`${debts.paidBefore} + coalesce(sum(${transactions.amount}), 0)`.mapWith(Number) }).from(debts)
            .leftJoin(transactions, eq(transactions.debtId, debts.id)).where(eq(debts.id, debt.id)).groupBy(debts.id),
        );
        const [g] = await withUser(userId, (tx) =>
          tx.select({ setAside: goalSetAside }).from(goals).where(eq(goals.id, goal.id)),
        );
        expect(d).toEqual({ setAside: 900_000, paid: 100_000 });
        expect(g).toEqual({ setAside: 2_500_000 });
      } finally {
        await cleanup(userId);
      }
    });

    it("counts a bill's amount until the cycle rolls, and again if the roll is undone", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const figure = async () => (await withUser(userId, (tx) => tx.select({ setAside: billSetAside }).from(bills).where(eq(bills.id, s.bill.id))))[0].setAside;
      try {
        await withUser(userId, (tx) => tx.update(bills).set({ setAsideBefore: 300_000, setAsideBeforeAt: ago(1), cycleStart: ago(2) }).where(eq(bills.id, s.bill.id)));
        expect(await figure()).toBe(300_000);
        await withUser(userId, (tx) => tx.update(bills).set({ cycleStart: new Date() }).where(eq(bills.id, s.bill.id)));
        expect(await figure()).toBe(0);
        await withUser(userId, (tx) => tx.update(bills).set({ cycleStart: ago(2) }).where(eq(bills.id, s.bill.id)));
        expect(await figure()).toBe(300_000);
      } finally {
        await cleanup(userId);
      }
    });

    it("counts an installment's amount until the next payment, and again if it is removed", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      try {
        const [inst] = await withUser(userId, (tx) =>
          tx.insert(installments).values({ userId, name: "Phone", monthlyAmount: 300_000, months: 6, dueDay: 1, nextDueDate: "2026-12-01", accountId: s.from.id, setAsideBefore: 500_000, setAsideBeforeAt: ago(1) }).returning(),
        );
        const figure = async () => (await withUser(userId, (tx) => tx.select({ setAside: installmentSetAside }).from(installments).where(eq(installments.id, inst.id))))[0].setAside;
        expect(await figure()).toBe(500_000);
        const [payment] = await withUser(userId, (tx) =>
          tx.insert(transactions).values({ userId, type: "expense", amount: 300_000, date: "2026-11-17", accountId: s.from.id, installmentId: inst.id, payee: "Phone" }).returning(),
        );
        expect(await figure()).toBe(0);
        await withUser(userId, (tx) => tx.delete(transactions).where(eq(transactions.id, payment.id)));
        expect(await figure()).toBe(500_000);
      } finally {
        await cleanup(userId);
      }
    });

    it("restamps a bill only when the amount changes, and refuses a negative one", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const { saveBill } = await import("../app/(app)/bills/actions");
      const form = (name: string, setAside: string) => {
        const data = new FormData();
        for (const [key, value] of Object.entries({ id: s.bill.id, name, amount: "10000", setAsideBefore: setAside, nextDueDate: "2026-12-01", repeat: "monthly", note: "" })) data.set(key, value);
        return data;
      };
      const stamp = async () => (await withUser(userId, (tx) => tx.select({ at: bills.setAsideBeforeAt, n: bills.setAsideBefore }).from(bills).where(eq(bills.id, s.bill.id))))[0];
      try {
        currentUser = userId;
        await withUser(userId, (tx) => tx.update(bills).set({ setAsideBefore: 300_000, setAsideBeforeAt: ago(10) }).where(eq(bills.id, s.bill.id)));
        expect((await saveBill({}, form("Rent 2", "3000"))).ok).toBe(true);
        expect((await stamp()).at.getTime()).toBeLessThan(ago(9).getTime());
        expect((await saveBill({}, form("Rent 2", "4000"))).ok).toBe(true);
        const changed = await stamp();
        expect(changed.n).toBe(400_000);
        expect(changed.at.getTime()).toBeGreaterThan(ago(1).getTime());
        expect((await saveBill({}, form("Rent 2", "-5"))).errors?.setAsideBefore).toBeTruthy();
      } finally {
        await cleanup(userId);
      }
    });
  });
  describe("goals are a jar", () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(fields)) data.set(key, value);
      return data;
    };

    it("marking a goal done hides it from Set aside and changes nothing else; reopening brings it back", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const { setGoalDone } = await import("../app/(app)/goals/actions");
      try {
        currentUser = userId;
        const [trip, other] = await withUser(userId, (tx) => tx.insert(goals).values([
          { userId, name: "Trip", target: 100_000, deadline: "2027-01-01", setAsideBefore: 20_000 },
          { userId, name: "Phone", target: 50_000, deadline: "2027-02-01" },
        ]).returning());
        await withUser(userId, (tx) => tx.insert(transactions).values([
          transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: trip.id, amount: 80_000 }),
          transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: other.id, amount: 10_000 }),
        ]));
        const snapshot = () => withUser(userId, async (tx) => ({
          figures: await tx.select({ id: goals.id, saved: goalSetAside }).from(goals).orderBy(goals.name),
          transfers: await tx.select().from(transactions).orderBy(transactions.id),
          accounts: await tx.select().from(accounts).orderBy(accounts.id),
          sets: await loadSetAsideRows(tx, userId),
        }));
        const before = await snapshot();
        expect(before.sets.total).toBe(110_000);

        await setGoalDone(form({ id: trip.id, done: "1" }));
        const done = await snapshot();
        expect(done.sets.rows.map((row) => row.name)).toEqual(["Phone"]);
        expect(done.sets.total).toBe(10_000);
        expect({ ...done, sets: 0 }).toEqual({ ...before, sets: 0 }); // figures, transfers and accounts identical

        await setGoalDone(form({ id: trip.id, done: "0" }));
        expect(await snapshot()).toEqual(before);
      } finally {
        await cleanup(userId);
      }
    });

    it("saves a goal with no account, and its figure can pass the target", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const { saveGoal } = await import("../app/(app)/goals/actions");
      try {
        currentUser = userId;
        const saved = await saveGoal({}, form({ id: "", name: "Trip", target: "1000", deadline: "2027-01-01", setAsideBefore: "1500", note: "" }));
        expect(saved.ok).toBe(true);
        const [goal] = await withUser(userId, (tx) => tx.select().from(goals));
        expect(goal.accountId).toBeNull();
        await withUser(userId, (tx) => tx.insert(transactions).values(transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: goal.id, amount: 50_000 })));
        const [row] = await withUser(userId, (tx) => tx.select({ saved: goalSetAside }).from(goals).where(eq(goals.id, goal.id)));
        expect(row.saved).toBe(200_000); // 1,500 already saved + 500 linked, over the 1,000 target
      } finally {
        await cleanup(userId);
      }
    });

    it("keeps each goal's figure through the migration's data step", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      try {
        const [goal] = await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Trip", target: 2_500_000, deadline: "2027-01-01", accountId: s.holding.id, savedBefore: 150_000, setAsideBefore: 1_500_000 }).returning());
        await withUser(userId, (tx) =>
          tx.insert(transactions).values([
            transfer(userId, s.from.id, s.holding.id, { goalId: goal.id, amount: 400_000 }), // an old Add money
            transfer(userId, s.from.id, s.holding.id, { setAsideGoalId: goal.id, amount: 200_000 }),
          ]),
        );
        const before = 150_000 + 400_000 + 200_000 + 1_500_000; // Saved + Set aside, as the owner saw them
        const file = readdirSync("db/migrations").find((name) => name.startsWith("0015"))!;
        const statements = readFileSync(`db/migrations/${file}`, "utf8").split("--> statement-breakpoint").map((part) => part.trim()).filter((part) => part.startsWith("UPDATE"));
        await withUser(userId, async (tx) => {
          for (const statement of statements) await tx.execute(sql.raw(statement)); // RLS limits each UPDATE to this user's rows
        });
        const [row] = await withUser(userId, (tx) => tx.select({ saved: goalSetAside, accountId: goals.accountId }).from(goals).where(eq(goals.id, goal.id)));
        expect(row).toEqual({ saved: before, accountId: null });
        expect((await withUser(userId, (tx) => tx.select().from(transactions).where(eq(transactions.goalId, goal.id)))).length).toBe(0);
      } finally {
        await cleanup(userId);
      }
    });

    it("lets an account be deleted while goals exist", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const { deleteAccount } = await import("../app/(app)/accounts/actions");
      try {
        currentUser = userId;
        await withUser(userId, (tx) => tx.insert(goals).values({ userId, name: "Trip", target: 100, deadline: "2027-01-01" }));
        expect(await deleteAccount(form({ id: s.holding.id }))).toEqual({});
        expect((await withUser(userId, (tx) => tx.select().from(accounts).where(eq(accounts.id, s.holding.id)))).length).toBe(0);
      } finally {
        await cleanup(userId);
      }
    });
  });

  describe("installments pick their account when paid", () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(fields)) data.set(key, value);
      return data;
    };
    const make = (userId: string, extra: Partial<typeof installments.$inferInsert> = {}) =>
      withUser(userId, async (tx) => (await tx.insert(installments).values({ userId, name: "Phone", monthlyAmount: 300_000, months: 6, dueDay: 1, nextDueDate: "2026-12-01", ...extra }).returning())[0]);

    it("saves an installment with no account", async () => {
      const userId = randomUUID();
      await setup(userId);
      const { saveInstallment } = await import("../app/(app)/installments/actions");
      try {
        currentUser = userId;
        const saved = await saveInstallment({}, form({ id: "", name: "Phone", monthlyAmount: "3000", months: "6", paidBefore: "", setAsideBefore: "", nextDueDate: "2026-12-01", note: "" }));
        expect(saved.ok).toBe(true);
        expect((await withUser(userId, (tx) => tx.select().from(installments)))[0].accountId).toBeNull();
      } finally {
        await cleanup(userId);
      }
    });

    it("pays from the chosen account, stores To as a label and rolls the due date", async () => {
      const userId = randomUUID();
      const s = await setup(userId);
      const { payInstallment } = await import("../app/(app)/installments/actions");
      try {
        currentUser = userId;
        const old = await make(userId, { accountId: s.holding.id }); // an old installment still pays from the picked account
        const result = await payInstallment({}, form({ installmentId: old.id, accountId: s.from.id, date: "2026-11-18", paidTo: "Set aside holding", note: "" }));
        expect(result.ok).toBe(true);
        const rows = await withUser(userId, (tx) => tx.select().from(transactions));
        expect(rows).toEqual([expect.objectContaining({ type: "expense", amount: 300_000, accountId: s.from.id, installmentId: old.id, paidTo: "Set aside holding", toAccountId: null })]);
        expect((await withUser(userId, (tx) => tx.select().from(installments).where(eq(installments.id, old.id))))[0].nextDueDate).toBe("2027-01-01");
      } finally {
        await cleanup(userId);
      }
    });

    it("refuses with no account, a short balance or an account that isn't yours", async () => {
      const [a, b] = [randomUUID(), randomUUID()];
      const [sa, sb] = [await setup(a), await setup(b)];
      const { payInstallment } = await import("../app/(app)/installments/actions");
      try {
        currentUser = a;
        const inst = await make(a);
        const pay = (accountId: string) => payInstallment({}, form({ installmentId: inst.id, accountId, date: "2026-11-18", paidTo: "", note: "" }));
        expect((await pay("")).errors?.accountId).toBeTruthy();
        expect((await pay(sb.from.id)).errors?.accountId).toBeTruthy();
        expect((await pay(sa.holding.id)).errors?.installmentId).toMatch(/Only/); // empty account: never negative
        expect(await withUser(a, (tx) => tx.select().from(transactions))).toEqual([]);
      } finally {
        await Promise.all([cleanup(a), cleanup(b)]);
      }
    });
  });
});

describe("set aside by account (pure)", () => {
  const row = (name: string, setAside: number, parts: { accountId: string | null; amount: number }[]) =>
    ({ kind: "bill" as const, id: name, name, setAside, outOf: setAside, ready: true, toGo: 0, full: false, parts });

  it("takes a debt's payments off the paying account first, then the biggest part, never below 0", () => {
    const parts = [{ accountId: "a", amount: 500 }, { accountId: "b", amount: 300 }];
    expect(reduceParts(parts, [{ accountId: "b", amount: 100 }])).toEqual([{ accountId: "a", amount: 500 }, { accountId: "b", amount: 200 }]);
    expect(reduceParts(parts, [{ accountId: "c", amount: 600 }])).toEqual([{ accountId: "b", amount: 200 }]);
    expect(reduceParts(parts, [{ accountId: "a", amount: 5_000 }])).toEqual([]);
  });

  it("groups by account in the given order with subtotals, an item split across accounts shows in each, and Not assigned comes last", () => {
    const rows = [
      row("Rent", 700, [{ accountId: "b", amount: 400 }, { accountId: "a", amount: 300 }]),
      row("Loan", 100, [{ accountId: null, amount: 100 }]),
    ];
    const groups = groupByAccount(rows, [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }]);
    expect(groups.map((g) => [g.name, g.subtotal, g.items.map((i) => i.amount)])).toEqual([["A", 300, [300]], ["B", 400, [400]], ["Not assigned", 100, [100]]]);
    expect(groups.reduce((sum, g) => sum + g.subtotal, 0)).toBe(800);
    expect(totalsByAccount(rows).get("a")).toBe(300);
  });
});
