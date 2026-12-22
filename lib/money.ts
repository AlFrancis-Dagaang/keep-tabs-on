import type { Account, Bill, BudgetMonth, Category, Transaction } from "@/db/schema";

export const currencies = ["PHP", "USD"] as const;
export type Currency = (typeof currencies)[number];

const formatters = Object.fromEntries(
  currencies.map((currency) => [currency, new Intl.NumberFormat("en-PH", { style: "currency", currency, currencyDisplay: "narrowSymbol" })]),
) as Record<Currency, Intl.NumberFormat>;

/** "1,234.56" → 123456 centavos. Null for anything else, including negatives: accounts hold money you have. */
export function parseMoney(input: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim().replaceAll(",", ""));
  if (!match) return null;
  const centavos = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(centavos) ? centavos : null;
}

export function formatMoney(centavos: number, currency: Currency): string {
  return formatters[currency].format(centavos / 100);
}

/** The symbol for a form label: "₱", "$". */
export function currencySymbol(currency: Currency): string {
  return formatters[currency].formatToParts(0).find((part) => part.type === "currency")!.value;
}

/** For a form field: 123456 → "1234.56". */
export function toInput(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

export type Entry = Pick<Transaction, "type" | "amount" | "accountId" | "toAccountId">;

/** starting + income − expenses + transfers in − transfers out. */
export function balanceOf(account: Pick<Account, "id" | "startingBalance">, entries: Entry[]): number {
  return entries.reduce((balance, { type, amount, accountId, toAccountId }) => {
    if (type === "transfer" && toAccountId === account.id) return balance + amount;
    if (accountId !== account.id) return balance;
    return type === "income" ? balance + amount : balance - amount;
  }, account.startingBalance);
}

/** Entries made by a bill, debt or installment drive their progress and due dates, so they can't be edited. */
export function isLinked(entry: Pick<Transaction, "billId" | "debtId" | "installmentId">): boolean {
  return !!(entry.billId || entry.debtId || entry.installmentId);
}

export type SetAside = { kind: "bill" | "debt" | "installment" | "goal"; id: string };

/** What a transfer was set aside for, if anything. Not a payment, so it never makes an entry linked. */
export function setAsideOf(entry: Pick<Transaction, "setAsideBillId" | "setAsideDebtId" | "setAsideGoalId" | "setAsideInstallmentId">): SetAside | null {
  if (entry.setAsideBillId) return { kind: "bill", id: entry.setAsideBillId };
  if (entry.setAsideDebtId) return { kind: "debt", id: entry.setAsideDebtId };
  if (entry.setAsideInstallmentId) return { kind: "installment", id: entry.setAsideInstallmentId };
  if (entry.setAsideGoalId) return { kind: "goal", id: entry.setAsideGoalId };
  return null;
}

/** The first account an edit would take below zero, with the balance it would end at; undefined when the edit is safe. */
export function balancesAfterEdit(accounts: Pick<Account, "id" | "name" | "startingBalance">[], entries: (Entry & { id: string })[], id: string, next: Entry) {
  const after = entries.map((entry) => (entry.id === id ? next : entry));
  return accounts.map(({ name, ...account }) => ({ name, balance: balanceOf(account, after) })).find(({ balance }) => balance < 0);
}

/** The sum of the balances of accounts counted in net worth. */
export function netWorth(accounts: { balance: number; includeInNetWorth: boolean }[]): number {
  return accounts.reduce((total, account) => total + (account.includeInNetWorth ? account.balance : 0), 0);
}

/** The starting balance that makes balanceOf(account) equal target. Can go below zero: it's only an adjustment. */
export function startingForBalance(account: Pick<Account, "id" | "startingBalance">, entries: Entry[], target: number): number {
  return account.startingBalance + (target - balanceOf(account, entries));
}

export const repeatLabels: Record<Bill["repeat"], string> = {
  weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly",
};

const monthsPerRepeat = { monthly: 1, quarterly: 3, yearly: 12 } as const;

/** The due date after this one. Month-based repeats land on dueDay, clamped to the month's length (Jan 31 → Feb 28 → Mar 31). */
export function nextDueDate(date: string, repeat: Bill["repeat"], dueDay: number): string {
  const [year, month, day] = date.split("-").map(Number);
  if (repeat === "weekly" || repeat === "biweekly") {
    return new Date(Date.UTC(year, month - 1, day + (repeat === "weekly" ? 7 : 14))).toISOString().slice(0, 10);
  }
  const target = month - 1 + monthsPerRepeat[repeat];
  const daysInTarget = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(dueDay, daysInTarget))).toISOString().slice(0, 10);
}

/** The due date before this one: the exact inverse of nextDueDate, so removing the payment that rolled a bill puts it back. */
export function previousDueDate(date: string, repeat: Bill["repeat"], dueDay: number): string {
  const [year, month, day] = date.split("-").map(Number);
  if (repeat === "weekly" || repeat === "biweekly") {
    return new Date(Date.UTC(year, month - 1, day - (repeat === "weekly" ? 7 : 14))).toISOString().slice(0, 10);
  }
  const target = month - 1 - monthsPerRepeat[repeat];
  const daysInTarget = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, target, Math.min(dueDay, daysInTarget))).toISOString().slice(0, 10);
}

/** Removing an installment payment steps the due date back a month, except the final payment, which never rolled it. */
export function installmentDueAfterRemove(date: string, dueDay: number, paidBefore: number, months: number): string {
  return paidBefore >= months ? date : previousDueDate(date, "monthly", dueDay);
}

/** The most an edited payment may be: what's left of the cap after the others. A bill's payment keeps its cycle open, so one centavo less. */
export function maxPaymentAmount(cap: number, others: number, keepOpen = false): number {
  return cap - others - (keepOpen ? 1 : 0);
}

/** How many of a progress bar's 12 blocks are filled. A block shows only once it's earned; all 12 only when fully paid. */
export function progressBlocks(paid: number, amount: number): number {
  return Math.min(12, Math.floor((paid * 12) / amount));
}

/** This month's first day, "YYYY-MM-01", on the Asia/Manila calendar rather than the server's UTC. */
export function manilaMonth(now: Date): string {
  return `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now).slice(0, 8)}01`;
}

function nextMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
}

export type BudgetLimit = Pick<BudgetMonth, "categoryId" | "month" | "budget">;
export type BudgetExpense = Pick<Transaction, "type" | "amount" | "date" | "categoryId" | "billId" | "debtId">;

/**
 * Budget, spent and left per spending category for one month. A category's limit is its latest row at or before
 * the month, so a later change never reaches back. Totals cover only categories with a limit.
 */
export function budgetFor(month: string, categories: Pick<Category, "id" | "name" | "kind">[], limits: BudgetLimit[], expenses: BudgetExpense[]) {
  const end = nextMonth(month);
  const rows = categories.filter((category) => category.kind === "spending").map(({ id, name }) => {
    const latest = limits.filter((limit) => limit.categoryId === id && limit.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0];
    const budget = latest?.budget ?? null;
    const spent = expenses
      .filter((e) => e.type === "expense" && e.categoryId === id && !e.billId && !e.debtId && e.date >= month && e.date < end)
      .reduce((total, e) => total + e.amount, 0);
    return { id, name, budget, spent, left: budget === null ? null : budget - spent };
  });
  const limited = rows.filter((row) => row.budget !== null);
  const budget = limited.reduce((total, row) => total + row.budget!, 0);
  const spent = limited.reduce((total, row) => total + row.spent, 0);
  return { month, rows, budget, spent, left: budget - spent };
}

/** Every month before thisMonth that had a limit or spending, newest first. Left is what was saved (negative when over). */
export function budgetHistory(thisMonth: string, categories: Pick<Category, "id" | "name" | "kind">[], limits: BudgetLimit[], expenses: BudgetExpense[]) {
  const starts = [...limits.map((limit) => limit.month), ...expenses.filter((e) => e.type === "expense").map((e) => `${e.date.slice(0, 8)}01`)];
  const months = [];
  for (let month = starts.sort()[0]; month && month < thisMonth; month = nextMonth(month)) {
    const result = budgetFor(month, categories, limits, expenses);
    const rows = result.rows.filter((row) => row.budget !== null || row.spent > 0);
    if (rows.length > 0) months.push({ ...result, rows });
  }
  return months.reverse();
}

export type InsightEntry = Pick<Transaction, "type" | "amount" | "date" | "categoryId" | "billId" | "debtId" | "installmentId" | "received" | "accountId" | "toAccountId" | "toName" | "setAsideBillId" | "setAsideDebtId" | "setAsideGoalId" | "setAsideInstallmentId">;

type SpentEntry = Pick<InsightEntry, "type" | "amount" | "date" | "accountId" | "toAccountId" | "toName" | "received">;

/** The ids of accounts left out of net worth. */
export function outsideNetWorth(accounts: { id: string; includeInNetWorth: boolean }[]): Set<string> {
  return new Set(accounts.filter((account) => !account.includeInNetWorth).map((account) => account.id));
}

/**
 * What an entry takes out of net worth: its amount when money leaves the net-worth accounts (an expense, or a transfer to
 * someone else or to an account outside net worth), else 0. Paying from an outside account was counted when it was funded.
 */
export function spentAmount(entry: SpentEntry, outside: Set<string>): number {
  if (entry.type === "income" || outside.has(entry.accountId)) return 0;
  if (entry.type === "transfer" && !entry.toName && !(entry.toAccountId && outside.has(entry.toAccountId))) return 0;
  return entry.amount;
}

/** Where spent money went: an expense's category, else Bills, Debts or Installments; a transfer's set-aside kind, else "Transfers out". */
export function spendName(entry: InsightEntry, categories: Pick<Category, "id" | "name">[]): string {
  if (entry.type === "transfer") {
    const kind = setAsideOf(entry)?.kind;
    return kind === "bill" ? "Bills" : kind === "debt" ? "Debts" : kind === "installment" ? "Installments" : kind === "goal" ? "Goals" : "Transfers out";
  }
  return categories.find((c) => c.id === entry.categoryId)?.name ?? (entry.billId ? "Bills" : entry.debtId ? "Debts" : entry.installmentId ? "Installments" : "Uncategorized");
}

/** Income (not what was received from someone) and spent during a month. Spent is money leaving net worth (see spentAmount); moving money between net-worth accounts is neither. */
export function monthTotals(month: string, entries: SpentEntry[], outside: Set<string>) {
  const end = nextMonth(month);
  const inMonth = entries.filter((e) => e.date >= month && e.date < end);
  return {
    income: inMonth.filter((e) => e.type === "income" && !e.received).reduce((sum, e) => sum + e.amount, 0),
    spent: inMonth.reduce((sum, e) => sum + spentAmount(e, outside), 0),
  };
}

/** The Monday and the Sunday (YYYY-MM-DD) of the week that holds `today`. */
export function weekRange(today: string): { from: string; to: string } {
  const day = new Date(`${today}T00:00:00Z`);
  const from = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: new Date(from.getTime() + 6 * 86_400_000).toISOString().slice(0, 10) };
}

/** Income (not received) and spent from `from` to `to`, both included; the same rules as monthTotals. */
export function weekTotals(from: string, to: string, entries: SpentEntry[], outside: Set<string>) {
  const inWeek = entries.filter((e) => e.date >= from && e.date <= to);
  return {
    income: inWeek.filter((e) => e.type === "income" && !e.received).reduce((sum, e) => sum + e.amount, 0),
    spent: inWeek.reduce((sum, e) => sum + spentAmount(e, outside), 0),
  };
}

/** Whether an entry is money received from someone: flagged income, or a transfer from an account outside net worth into a net-worth one. */
export function isReceived(e: Pick<SpentEntry, "type" | "accountId" | "toAccountId" | "received">, outside: Set<string>): boolean {
  return e.type === "income" ? e.received : e.type === "transfer" && outside.has(e.accountId) && !!e.toAccountId && !outside.has(e.toAccountId);
}

/**
 * Checks a month: the change in net worth (the balances at the month's end minus the month before's) should equal income + received − spent
 * (see monthTotals and isReceived). `off` is the difference, 0 when they agree. Money landing in an account outside net worth
 * does not move net worth, so it is left out of what is expected. A balance edit moves a starting balance at both ends and cancels.
 */
export function netWorthCheck(
  month: string,
  accounts: Pick<Account, "id" | "startingBalance" | "includeInNetWorth">[],
  entries: (Entry & SpentEntry)[],
  outside: Set<string>,
) {
  const worthBefore = (before: string) => netWorth(accounts.map((account) => ({ balance: balanceOf(account, entries.filter((e) => e.date < before)), includeInNetWorth: account.includeInNetWorth })));
  const change = worthBefore(nextMonth(month)) - worthBefore(month);
  const landing = entries.filter((e) => e.date >= month && e.date < nextMonth(month) && !(e.type === "income" && outside.has(e.accountId)));
  const received = landing.filter((e) => isReceived(e, outside)).reduce((sum, e) => sum + e.amount, 0);
  const { income, spent } = monthTotals(month, landing, outside);
  const expected = income + received - spent;
  return { change, expected, off: change - expected };
}

/** Sum and count per type for today, the month of `today` and all entries: the Activity totals grid. Income leaves out received money, which has its own row. */
export function periodTotals(entries: Pick<SpentEntry, "type" | "amount" | "date" | "accountId" | "toAccountId" | "received">[], today: string, outside: Set<string>) {
  const tally = (own: typeof entries) => ({ sum: own.reduce((total, e) => total + e.amount, 0), count: own.length });
  const sums = (inPeriod: (date: string) => boolean) => {
    const inside = entries.filter((e) => inPeriod(e.date));
    return {
      ...(Object.fromEntries((["expense", "income", "transfer"] as const).map((type) => [type, tally(inside.filter((e) => e.type === type && !(type === "income" && e.received)))])) as Record<Transaction["type"], { sum: number; count: number }>),
      received: tally(inside.filter((e) => isReceived(e, outside))),
    };
  };
  return { today: sums((date) => date === today), month: sums((date) => date.slice(0, 7) === today.slice(0, 7)), all: sums(() => true) };
}

/** A month's spent money by group, biggest first (see spendName). */
export function spendingByCategory(month: string, entries: InsightEntry[], categories: Pick<Category, "id" | "name">[], outside: Set<string>): { name: string; amount: number }[] {
  const end = nextMonth(month);
  const totals = new Map<string, number>();
  for (const e of entries) {
    const amount = spentAmount(e, outside);
    if (amount === 0 || e.date < month || e.date >= end) continue;
    const name = spendName(e, categories);
    totals.set(name, (totals.get(name) ?? 0) + amount);
  }
  return [...totals].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
}

/** Income and spent for the six months ending at `month`, oldest first. */
export function monthlyTrend(month: string, entries: SpentEntry[], outside: Set<string>): { month: string; income: number; spent: number }[] {
  const months: string[] = [];
  for (let m = month, i = 0; i < 6; m = previousMonth(m), i++) months.unshift(m);
  return months.map((m) => ({ month: m, ...monthTotals(m, entries, outside) }));
}

/** The month before a "YYYY-MM-01" month. */
export function previousMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 10);
}

/** Percent change from last month's total, rounded; null when last month had none, since there is nothing to compare with. */
export function monthChange(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

/** How close a bill is: overdue before today, soon within days of today, else upcoming. */
export function billStatus(nextDueDate: string, today: string, days = 3): "overdue" | "soon" | "upcoming" {
  if (nextDueDate < today) return "overdue";
  const [year, month, day] = today.split("-").map(Number);
  return nextDueDate <= new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10) ? "soon" : "upcoming";
}

/** Bills due on or before today + days (overdue ones too), and what's left to pay on them this cycle. */
export function billsDueSoon(bills: (Pick<Bill, "nextDueDate" | "amount"> & { paid: number })[], today: string, days = 7) {
  const [year, month, day] = today.split("-").map(Number);
  const until = new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  const due = bills.filter((bill) => bill.nextDueDate <= until);
  return { count: due.length, left: due.reduce((sum, bill) => sum + bill.amount - bill.paid, 0) };
}

export const directionLabels = { owe: "You owe", owed: "Owed to you" } as const;

/** First and last day of a "YYYY-MM-01" month. */
export function monthRange(month: string): { from: string; to: string } {
  const [year, m] = month.split("-").map(Number);
  return { from: month, to: new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10) };
}

function isDate(value: string | undefined): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** A date filter from search params. Anything that isn't a real YYYY-MM-DD is dropped, and an inverted pair is ignored. */
export function parseRange(from?: string, to?: string): { from?: string; to?: string } {
  const range = { from: isDate(from) ? from : undefined, to: isDate(to) ? to : undefined };
  return range.from && range.to && range.from > range.to ? {} : range;
}

/** Each entry, oldest first as given, with its effect on the account and the balance after it. */
export function accountHistory<T extends Entry>(account: Pick<Account, "id" | "startingBalance">, entries: T[]) {
  let balance = account.startingBalance;
  return entries.map((entry) => {
    const change = balanceOf({ id: account.id, startingBalance: 0 }, [entry]);
    balance += change;
    return { ...entry, change, balanceAfter: balance };
  });
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

/** What is left on a debt, said the way the page does: "₱8,000.00 left to pay", or "Paid off" / "Collected" when nothing is. */
export function debtLeft(left: number, owed: boolean, money: (centavos: number) => string): string {
  if (left > 0) return `${money(left)} left to ${owed ? "receive" : "pay"}`;
  return owed ? "Collected" : "Paid off";
}

/** "2027-01-02" → "Jan 2, 2027". Read as UTC so the server's zone never shifts the day. */
export function formatDate(date: string): string {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

/** The clock time of a moment on the Asia/Manila clock: "3:42 PM". */
export function formatTime(moment: Date): string {
  return timeFormat.format(moment);
}

/** An ilike pattern that finds q anywhere, treating %, _ and \ in it literally. */
export function likePattern(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`;
}

export const maxItems = 30;

/** The rows of a split expense, from the form's parallel name and amount lists: 2 to 30 items, a name and an amount above zero each. */
export function parseItems(names: string[], amounts: string[]): { items: { name: string; amount: number }[]; total: number } | { error: string } {
  if (names.length < 2) return { error: "Add at least 2 items, or turn the split off." };
  if (names.length > maxItems) return { error: `Keep it to ${maxItems} items.` };
  const items: { name: string; amount: number }[] = [];
  for (const [i, raw] of names.entries()) {
    const name = raw.trim();
    const amount = parseMoney(amounts[i] ?? "");
    if (!name || name.length > 60) return { error: `Item ${i + 1} needs a name under 60 characters.` };
    if (!amount) return { error: `Item ${i + 1} needs an amount above zero, like 120.50.` };
    items.push({ name, amount });
  }
  return { items, total: items.reduce((sum, item) => sum + item.amount, 0) };
}

const dayMs = 86_400_000;

/** The first existing entry a pending row may be a second copy of: same amount, within a day, and it moved money the same way in the same account. */
export function findLookAlike(
  row: { accountId: string; amount: number; direction: "in" | "out"; date: string },
  entries: Pick<Transaction, "type" | "amount" | "date" | "accountId" | "toAccountId" | "payee">[],
): { label: string; date: string } | undefined {
  const at = Date.parse(`${row.date}T00:00:00Z`);
  const match = entries.find((entry) => {
    if (entry.amount !== row.amount || Math.abs(Date.parse(`${entry.date}T00:00:00Z`) - at) > dayMs) return false;
    if (row.direction === "out") return (entry.type === "expense" || entry.type === "transfer") && entry.accountId === row.accountId;
    return (entry.type === "income" && entry.accountId === row.accountId) || (entry.type === "transfer" && entry.toAccountId === row.accountId);
  });
  return match && { label: match.payee ?? match.type, date: match.date };
}
