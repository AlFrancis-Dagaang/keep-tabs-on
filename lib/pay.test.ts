import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { accounts, bills, debts, installments, transactions } from "../db/schema";
import { withUser } from "./db";
import { formatMoney } from "./money";
import { paidThisCycle, payBill, payDebt, payInstallment } from "./pay";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const money = (centavos: number) => formatMoney(centavos, "PHP");
const when = { date: "2026-12-24", paidTo: null, note: null };

// Runs against the dev database as app_user, like entries.test.ts. These cores hold the rules the Bills, Debts and Installments pages use.
describe.skipIf(!process.env.DATABASE_URL)("payBill, payDebt and payInstallment", () => {
  async function setup(userId: string, balance = 100_000) {
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Pay test", startingBalance: balance }).returning());
    return account;
  }
  const cleanup = (userId: string) =>
    withUser(userId, async (tx) => {
      await tx.delete(transactions).where(eq(transactions.userId, userId));
      await tx.delete(bills).where(eq(bills.userId, userId));
      await tx.delete(debts).where(eq(debts.userId, userId));
      await tx.delete(installments).where(eq(installments.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
    });
  const newBill = (userId: string) => withUser(userId, async (tx) => (await tx.insert(bills).values({ userId, name: "Meralco", amount: 30_000, nextDueDate: "2026-12-25", dueDay: 25, repeat: "monthly" }).returning())[0]);

  it("pays part of a bill, then the rest, which rolls the due date", async () => {
    const user = randomUUID();
    const account = await setup(user);
    const bill = await newBill(user);
    try {
      const part = await withUser(user, (tx) => payBill(tx, user, money, { billId: bill.id, accountId: account.id, amount: 10_000, ...when }));
      expect(part).toMatchObject({ ok: true, completed: false });
      expect(part.saved?.headline).toBe("Paid");
      expect(await withUser(user, (tx) => paidThisCycle(tx, bill.id))).toBe(10_000);
      const rest = await withUser(user, (tx) => payBill(tx, user, money, { billId: bill.id, accountId: account.id, amount: 20_000, ...when }));
      expect(rest).toMatchObject({ ok: true, completed: true });
      expect(rest.saved?.headline).toBe("Paid in full");
      const [rolled] = await withUser(user, (tx) => tx.select().from(bills).where(eq(bills.id, bill.id)));
      expect(rolled.nextDueDate).toBe("2027-01-25");
      expect(await withUser(user, (tx) => paidThisCycle(tx, bill.id))).toBe(0);
    } finally {
      await cleanup(user);
    }
  });

  it("refuses more than is left, more than the balance, another user's bill and an account that is not the user's", async () => {
    const user = randomUUID();
    const account = await setup(user, 5_000);
    const bill = await newBill(user);
    try {
      const pay = (accountId: string, amount: number, billId = bill.id) => withUser(user, (tx) => payBill(tx, user, money, { billId, accountId, amount, ...when }));
      expect((await pay(account.id, 30_001)).errors?.amount).toBe(`Only ${money(30_000)} left this cycle.`);
      expect((await pay(account.id, 10_000)).errors?.amount).toBe(`Only ${money(5_000)} in Pay test.`);
      expect((await pay(randomUUID(), 1_000)).errors?.accountId).toBe("Pick an account.");
      expect((await pay(account.id, 1_000, randomUUID())).errors?.amount).toBe("This bill is gone. Close and refresh.");
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });

  it("pays a debt you owe as an expense and receives one owed to you as income, up to what is left", async () => {
    const user = randomUUID();
    const account = await setup(user);
    try {
      const [owe, owed] = await withUser(user, (tx) => tx.insert(debts).values([
        { userId: user, name: "Loan", direction: "owe", total: 50_000, deadline: "2027-06-01" },
        { userId: user, name: "Ana", direction: "owed", total: 20_000, deadline: "2027-06-01" },
      ]).returning());
      const paid = await withUser(user, (tx) => payDebt(tx, user, money, { debtId: owe.id, accountId: account.id, amount: 50_000, ...when }));
      expect(paid.saved?.headline).toBe("Paid off");
      const received = await withUser(user, (tx) => payDebt(tx, user, money, { debtId: owed.id, accountId: account.id, amount: 5_000, ...when }));
      expect(received.saved?.headline).toBe("Received");
      const over = await withUser(user, (tx) => payDebt(tx, user, money, { debtId: owed.id, accountId: account.id, amount: 15_001, ...when }));
      expect(over.errors?.amount).toBe(`Only ${money(15_000)} left to receive.`);
      const types = (await withUser(user, (tx) => tx.select({ type: transactions.type }).from(transactions))).map((row) => row.type).sort();
      expect(types).toEqual(["expense", "income"]);
    } finally {
      await cleanup(user);
    }
  });

  it("pays an installment's monthly amount and rolls the due date, until the last payment", async () => {
    const user = randomUUID();
    const account = await setup(user);
    try {
      const [installment] = await withUser(user, (tx) => tx.insert(installments).values({ userId: user, name: "Phone", monthlyAmount: 4_000, months: 2, dueDay: 25, nextDueDate: "2026-12-25" }).returning());
      const first = await withUser(user, (tx) => payInstallment(tx, user, money, { installmentId: installment.id, accountId: account.id, ...when }));
      expect(first.saved?.headline).toBe("Paid");
      const [rolled] = await withUser(user, (tx) => tx.select().from(installments).where(eq(installments.id, installment.id)));
      expect(rolled.nextDueDate).toBe("2027-01-25");
      const last = await withUser(user, (tx) => payInstallment(tx, user, money, { installmentId: installment.id, accountId: account.id, ...when }));
      expect(last.saved?.headline).toBe("Paid off");
      const again = await withUser(user, (tx) => payInstallment(tx, user, money, { installmentId: installment.id, accountId: account.id, ...when }));
      expect(again.errors?.installmentId).toBe("Already paid in full.");
      const [amount] = await withUser(user, (tx) => tx.select({ amount: transactions.amount }).from(transactions).limit(1));
      expect(amount.amount).toBe(4_000);
    } finally {
      await cleanup(user);
    }
  });

  it("refuses an installment payment that would take the account below zero", async () => {
    const user = randomUUID();
    const account = await setup(user, 3_000);
    try {
      const [installment] = await withUser(user, (tx) => tx.insert(installments).values({ userId: user, name: "Phone", monthlyAmount: 4_000, months: 3, dueDay: 25, nextDueDate: "2026-12-25" }).returning());
      const result = await withUser(user, (tx) => payInstallment(tx, user, money, { installmentId: installment.id, accountId: account.id, ...when }));
      expect(result.errors?.installmentId).toBe(`Only ${money(3_000)} in Pay test.`);
      expect(await withUser(user, (tx) => tx.select().from(transactions))).toEqual([]);
    } finally {
      await cleanup(user);
    }
  });
});
