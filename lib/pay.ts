import { and, count, eq, gt, sql, sum } from "drizzle-orm";
import type { Paid } from "@/components/finished-screen";
import { bills, debts, installments, transactions } from "@/db/schema";
import { loadBalances } from "@/lib/balances";
import type { Tx } from "@/lib/db";
import { formatDate, nextDueDate, progressBlocks } from "@/lib/money";

type Money = (centavos: number) => string;
export type Payment = { accountId: string; amount: number; date: string; paidTo: string | null; note: string | null };
/** What a payment did: the refusal, or what the finished screen shows. `paymentId` is the new entry, for the photo and for Undo. */
export type Paying = { ok?: true; completed?: boolean; errors?: Partial<Record<"amount" | "accountId" | "installmentId", string>>; saved?: Paid; paymentId?: string };

/** What's been paid toward the bill since its current cycle started. */
export async function paidThisCycle(tx: Tx, billId: string) {
  // Compared in SQL: a JS Date drops cycle_start's microseconds, which would count the payment that closed the last cycle.
  const [row] = await tx.select({ paid: sum(transactions.amount).mapWith(Number) }).from(transactions)
    .innerJoin(bills, eq(transactions.billId, bills.id))
    .where(and(eq(bills.id, billId), gt(transactions.createdAt, bills.cycleStart)));
  return row?.paid ?? 0;
}

/** What's been paid (or received) through Keep tabs on, not counting what came before tracking. */
export async function paidPayments(tx: Tx, debtId: string) {
  const [row] = await tx.select({ paid: sum(transactions.amount).mapWith(Number) }).from(transactions).where(eq(transactions.debtId, debtId));
  return row?.paid ?? 0;
}

/** Payments recorded through Keep tabs on, not counting the months paid before tracking. */
export async function recordedPayments(tx: Tx, installmentId: string) {
  const [row] = await tx.select({ n: count() }).from(transactions).where(eq(transactions.installmentId, installmentId));
  return row?.n ?? 0;
}

/** Saves an expense linked to the bill. Paying the rest of the cycle rolls the due date in the same transaction. The body of the Bills page's payBill, shared with the bot. */
export async function payBill(tx: Tx, userId: string, money: Money, payment: Payment & { billId: string }): Promise<Paying> {
  const { accounts, balance } = await loadBalances(tx, userId, { lock: true });
  const [bill] = await tx.select().from(bills).where(and(eq(bills.id, payment.billId), eq(bills.userId, userId))).for("update");
  if (!bill) return { errors: { amount: "This bill is gone. Close and refresh." } };
  // FKs skip RLS, so only an account found among the user's own rows gets saved.
  const from = accounts.find((account) => account.id === payment.accountId);
  if (!from) return { errors: { accountId: "Pick an account." } };
  const left = bill.amount - (await paidThisCycle(tx, bill.id));
  if (payment.amount > left) return { errors: { amount: `Only ${money(left)} left this cycle.` } };
  if (balance(from.id)! < payment.amount) return { errors: { amount: `Only ${money(balance(from.id)!)} in ${from.name}.` } };

  const completed = payment.amount === left;
  const [{ id: paymentId }] = await tx.insert(transactions).values({
    userId, type: "expense", amount: payment.amount, date: payment.date, accountId: from.id, billId: bill.id, payee: bill.name, paidTo: payment.paidTo, note: payment.note,
    // The cycle it closes: kept in SQL (a JS Date drops microseconds) so removing this payment can reopen that cycle.
    rolledCycleStart: completed ? sql`(select cycle_start from bills where id = ${bill.id})` : null,
  }).returning({ id: transactions.id });
  const next = nextDueDate(bill.nextDueDate, bill.repeat, bill.dueDay);
  if (completed) {
    // now() is the transaction's start, the same as this payment's created_at, so it counts toward the cycle it closed.
    await tx.update(bills).set({ nextDueDate: next, cycleStart: sql`now()` })
      .where(eq(bills.id, bill.id));
  }
  const paidNow = bill.amount - left + payment.amount;
  const account = { label: `${from.name} now`, value: money(balance(from.id)! - payment.amount) };
  const saved: Paid = {
    headline: completed ? "Paid in full" : "Paid",
    amount: `−${money(payment.amount)}`,
    chip: `${bill.name} · from ${from.name} · ${formatDate(payment.date)}`,
    figures: [
      completed
        ? { label: "This cycle", value: "Complete", sub: `${money(bill.amount)} of ${money(bill.amount)} · next due ${formatDate(next)}` }
        : { label: "Left this cycle", value: money(bill.amount - paidNow), sub: `${money(paidNow)} of ${money(bill.amount)} paid · due ${formatDate(bill.nextDueDate)}` },
      account,
    ],
    blocks: progressBlocks(paidNow, bill.amount), win: completed, href: `/bills/${bill.id}`, view: `View ${bill.name}`,
  };
  return { ok: true, completed, saved, paymentId };
}

/** Saves an expense (you owe) or income (owed to you) linked to the debt, up to what's left. The body of the Debts page's payDebt, shared with the bot. */
export async function payDebt(tx: Tx, userId: string, money: Money, payment: Payment & { debtId: string }): Promise<Paying> {
  const { accounts, balance } = await loadBalances(tx, userId, { lock: true });
  const [debt] = await tx.select().from(debts).where(and(eq(debts.id, payment.debtId), eq(debts.userId, userId))).for("update");
  if (!debt) return { errors: { amount: "This debt is gone. Close and refresh." } };
  // FKs skip RLS, so only an account found among the user's own rows gets saved.
  const from = accounts.find((account) => account.id === payment.accountId);
  if (!from) return { errors: { accountId: "Pick an account." } };
  const left = debt.total - debt.paidBefore - (await paidPayments(tx, debt.id));
  const receiving = debt.direction === "owed";
  if (payment.amount > left) return { errors: { amount: `Only ${money(left)} left to ${receiving ? "receive" : "pay"}.` } };
  if (!receiving && balance(from.id)! < payment.amount) return { errors: { amount: `Only ${money(balance(from.id)!)} in ${from.name}.` } };

  const [{ id: paymentId }] = await tx.insert(transactions).values({
    userId, type: receiving ? "income" : "expense", amount: payment.amount, date: payment.date, accountId: from.id, debtId: debt.id, payee: debt.name, paidTo: payment.paidTo, note: payment.note,
  }).returning({ id: transactions.id });
  const completed = payment.amount === left;
  const paidNow = debt.total - left + payment.amount;
  const verb = receiving ? "received" : "paid";
  const saved: Paid = {
    headline: receiving ? "Received" : completed ? "Paid off" : "Paid",
    amount: `${receiving ? "+" : "−"}${money(payment.amount)}`,
    chip: `${debt.name} · ${receiving ? "to" : "from"} ${from.name} · ${formatDate(payment.date)}`,
    figures: [
      completed
        ? { label: "Debt", value: receiving ? "Collected in full" : "Paid off", sub: `${money(debt.total)} of ${money(debt.total)} ${verb}` }
        : { label: `Left to ${receiving ? "receive" : "pay"}`, value: money(debt.total - paidNow), sub: `${money(paidNow)} of ${money(debt.total)} ${verb}` },
      { label: `${from.name} now`, value: money(balance(from.id)! + (receiving ? payment.amount : -payment.amount)) },
    ],
    blocks: progressBlocks(paidNow, debt.total), win: completed, href: `/debts/${debt.id}`, view: `View ${debt.name}`,
  };
  return { ok: true, completed, saved, paymentId };
}

/** Saves one month's expense from the account picked and rolls the due date, unless it was the last payment. The amount is the installment's own. The body of the Installments page's payInstallment, shared with the bot. */
export async function payInstallment(tx: Tx, userId: string, money: Money, payment: Omit<Payment, "amount"> & { installmentId: string }): Promise<Paying> {
  const { accounts: owned, balance } = await loadBalances(tx, userId, { lock: true });
  const [installment] = await tx.select().from(installments)
    .where(and(eq(installments.id, payment.installmentId), eq(installments.userId, userId))).for("update");
  if (!installment) return { errors: { installmentId: "This installment is gone. Close and refresh." } };
  const paid = installment.paidBefore + (await recordedPayments(tx, installment.id));
  if (paid >= installment.months) return { errors: { installmentId: "Already paid in full." } };
  // FKs skip RLS, so only an account found among the user's own rows gets saved.
  const from = owned.find((account) => account.id === payment.accountId);
  if (!from) return { errors: { accountId: "Pick an account." } };
  if (balance(from.id)! < installment.monthlyAmount) {
    return { errors: { installmentId: `Only ${money(balance(from.id)!)} in ${from.name}.` } };
  }
  const [{ id: paymentId }] = await tx.insert(transactions).values({
    userId, type: "expense", amount: installment.monthlyAmount, date: payment.date, accountId: from.id,
    installmentId: installment.id, payee: installment.name, paidTo: payment.paidTo, note: payment.note,
  }).returning({ id: transactions.id });
  const next = nextDueDate(installment.nextDueDate, "monthly", installment.dueDay);
  const finished = paid + 1 >= installment.months;
  if (!finished) {
    await tx.update(installments).set({ nextDueDate: next })
      .where(eq(installments.id, installment.id));
  }
  const done = paid + 1;
  const saved: Paid = {
    headline: finished ? "Paid off" : "Paid",
    amount: `−${money(installment.monthlyAmount)}`,
    chip: `${installment.name} · from ${from.name} · ${formatDate(payment.date)}`,
    figures: [
      finished
        ? { label: "Installment", value: "Paid off", sub: `${installment.months} of ${installment.months} payments done` }
        : { label: "Left", value: money((installment.months - done) * installment.monthlyAmount), sub: `${done} of ${installment.months} payments done · next ${formatDate(next)}` },
      { label: `${from.name} now`, value: money(balance(from.id)! - installment.monthlyAmount) },
    ],
    blocks: progressBlocks(done, installment.months), win: finished, href: `/installments/${installment.id}`, view: `View ${installment.name}`,
  };
  return { ok: true, saved, paymentId };
}
