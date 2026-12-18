import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { accounts, bills, debts, goals, installments } from "@/db/schema";
import type { Tx } from "@/lib/db";

/** The user's bills, debts, installments and goals as the For choices of a transfer: value is "kind:id". */
export async function loadSetAsideItems(tx: Tx, userId: string) {
  const named = [
    ["bill", "Bills", bills],
    ["debt", "Debts", debts],
    ["installment", "Installments", installments],
    ["goal", "Goals", goals],
  ] as const;
  const groups = await Promise.all(named.map(async ([kind, group, table]) => {
    const rows = await tx.select({ id: table.id, name: table.name }).from(table).where(eq(table.userId, userId)).orderBy(asc(table.name));
    return rows.map((row) => ({ value: `${kind}:${row.id}`, name: row.name, group }));
  }));
  return groups.flat();
}

// One correlated subquery per kind, so a page's paid sum (a left join on transactions) isn't multiplied by a second join.
// Aliased `sa`, and the outer table named in full: drizzle drops the qualifier in a single-table select, and a bare "id" would read sa.id.
// `before` is the amount set aside before tracking (set_aside_before), added once the item says it still counts.
const sum = (kind: "bill" | "debt" | "installment" | "goal", table: string, since = sql``, before = sql.raw(`"${table}"."set_aside_before"`)) =>
  sql<number>`coalesce((select sum(sa.amount) from transactions sa where sa.${sql.raw(`set_aside_${kind}_id`)} = ${sql.identifier(table)}.id${since}), 0) + ${before}`.mapWith(Number);

// Which transfers still count, shared by the item's total and its split by account so the two can't drift.
const billSince = sql` and sa.created_at > "bills"."cycle_start"`;
const installmentSince = sql` and sa.created_at > coalesce((select max(p.created_at) from transactions p where p.installment_id = "installments"."id"), '-infinity')`;

/** Set aside for a bill this cycle: transfers after the cycle start, like what's paid, plus the before-tracking amount until the cycle rolls past it. */
export const billSetAside = sum(
  "bill",
  "bills",
  billSince,
  sql`case when "bills"."cycle_start" <= "bills"."set_aside_before_at" then "bills"."set_aside_before" else 0 end`,
);
/** Set aside for an installment since its last payment, plus the before-tracking amount until a payment comes after it. */
export const installmentSetAside = sum(
  "installment",
  "installments",
  installmentSince,
  sql`case when not exists (select 1 from transactions p where p.installment_id = "installments"."id" and p.created_at > "installments"."set_aside_before_at") then "installments"."set_aside_before" else 0 end`,
);
/** Set aside for a debt or a goal: everything linked plus the before-tracking amount, payments don't reduce it. */
export const debtSetAside = sum("debt", "debts");
export const goalSetAside = sum("goal", "goals");

// Debt payments (expenses or income linked by debt_id) and paid so far, for the Set aside page. paid includes the before-tracking amount; payments does not.
const debtPayments = sql<number>`coalesce((select sum(p.amount) from transactions p where p.debt_id = "debts"."id"), 0)`.mapWith(Number);
const debtPaid = sql<number>`"debts"."paid_before" + coalesce((select sum(p.amount) from transactions p where p.debt_id = "debts"."id"), 0)`.mapWith(Number);

/** Money set aside in one account; a null account is "Not assigned". */
export type Part = { accountId: string | null; amount: number };

export type SetAsideRow = { kind: "bill" | "debt" | "installment" | "goal"; id: string; name: string; setAside: number; outOf: number; ready: boolean; toGo: number; full: boolean; parts: Part[] };

/** Adds up parts that sit in the same account. */
function mergeParts(parts: Part[]): Part[] {
  const merged = new Map<string | null, number>();
  for (const { accountId, amount } of parts) merged.set(accountId, (merged.get(accountId) ?? 0) + amount);
  return [...merged].map(([accountId, amount]) => ({ accountId, amount })).filter((part) => part.amount > 0);
}

/** A debt's payments come off the account each was paid from first, then off the biggest part; no part goes below 0. */
export function reduceParts(parts: Part[], payments: Part[]): Part[] {
  const left = mergeParts(parts);
  let rest = 0;
  for (const payment of payments) {
    const part = left.find((p) => p.accountId === payment.accountId);
    const take = Math.min(payment.amount, part?.amount ?? 0);
    if (part) part.amount -= take;
    rest += payment.amount - take;
  }
  for (const part of left.sort((a, b) => b.amount - a.amount)) {
    const take = Math.min(rest, part.amount);
    part.amount -= take;
    rest -= take;
  }
  return left.filter((part) => part.amount > 0);
}

/** What each account holds across all rows; the Total is the sum of these. */
export function totalsByAccount(rows: Pick<SetAsideRow, "parts">[]): Map<string | null, number> {
  const totals = new Map<string | null, number>();
  for (const { parts } of rows) for (const { accountId, amount } of parts) totals.set(accountId, (totals.get(accountId) ?? 0) + amount);
  return totals;
}

/** The Set aside page's groups: one per account in the given order, then "Not assigned". An item split across accounts shows in each with that account's amount. */
export function groupByAccount(rows: SetAsideRow[], accounts: { id: string; name: string }[]) {
  const groups = [...accounts.map((a) => ({ accountId: a.id as string | null, name: a.name })), { accountId: null, name: "Not assigned" }];
  return groups
    .map((group) => {
      const items = rows.flatMap((row) => row.parts.filter((part) => part.accountId === group.accountId).map((part) => ({ row, amount: part.amount })));
      return { ...group, items: items.sort((a, b) => b.amount - a.amount || a.row.name.localeCompare(b.row.name)), subtotal: items.reduce((sum, item) => sum + item.amount, 0) };
    })
    .filter((group) => group.items.length > 0);
}

type Kind = SetAsideRow["kind"];
// Transfers set aside for each item, by the account they went to, counting only what the item's total counts.
async function transferParts(tx: Tx, kind: Kind, table: "bills" | "debts" | "installments" | "goals", since = sql``) {
  const { rows } = await tx.execute<{ id: string; account: string | null; amount: string }>(
    sql`select sa.${sql.raw(`set_aside_${kind}_id`)} as id, sa.to_account_id as account, sum(sa.amount) as amount from transactions sa join ${sql.identifier(table)} on ${sql.identifier(table)}.id = sa.${sql.raw(`set_aside_${kind}_id`)}${since} group by 1, 2`,
  );
  const byItem = new Map<string, Part[]>();
  for (const row of rows) byItem.set(row.id, [...(byItem.get(row.id) ?? []), { accountId: row.account, amount: Number(row.amount) }]);
  return byItem;
}

/** An item's parts: its transfers by account, plus what its total holds beyond them (the before-tracking amount) in the account picked on its form. */
function withBefore(total: number, transfers: Part[], beforeAccountId: string | null): Part[] {
  const before = total - transfers.reduce((sum, part) => sum + part.amount, 0);
  return mergeParts([...transfers, { accountId: beforeAccountId, amount: before }]);
}

/** Everything set aside, biggest first, for the Set aside page. Items with nothing set aside are left out; total sums Set aside only. */
export async function loadSetAsideRows(tx: Tx, userId: string) {
  const [billRows, debtRows, installmentRows, goalRows, billParts, debtParts, installmentParts, goalParts, debtPaidFrom] = await Promise.all([
    tx.select({ id: bills.id, name: bills.name, setAside: billSetAside, outOf: bills.amount, beforeAccountId: bills.setAsideBeforeAccountId }).from(bills).where(eq(bills.userId, userId)),
    tx.select({ id: debts.id, name: debts.name, setAside: debtSetAside, outOf: debts.total, direction: debts.direction, paid: debtPaid, payments: debtPayments, beforeAccountId: debts.setAsideBeforeAccountId }).from(debts).where(eq(debts.userId, userId)),
    tx.select({ id: installments.id, name: installments.name, setAside: installmentSetAside, outOf: installments.monthlyAmount, beforeAccountId: installments.setAsideBeforeAccountId, done: sql<boolean>`"installments"."paid_before" + (select count(*) from transactions p where p.installment_id = "installments"."id") >= "installments"."months"` }).from(installments).where(eq(installments.userId, userId)),
    tx.select({ id: goals.id, name: goals.name, setAside: goalSetAside, outOf: goals.target, beforeAccountId: goals.setAsideBeforeAccountId }).from(goals).where(and(eq(goals.userId, userId), isNull(goals.doneAt))),
    transferParts(tx, "bill", "bills", billSince),
    transferParts(tx, "debt", "debts"),
    transferParts(tx, "installment", "installments", installmentSince),
    transferParts(tx, "goal", "goals"),
    tx.execute<{ id: string; account: string; amount: string }>(sql`select p.debt_id as id, p.account_id as account, sum(p.amount) as amount from transactions p where p.debt_id is not null group by 1, 2`),
  ]);
  const paidFrom = new Map<string, Part[]>();
  for (const row of debtPaidFrom.rows) paidFrom.set(row.id, [...(paidFrom.get(row.id) ?? []), { accountId: row.account, amount: Number(row.amount) }]);
  const split = <T extends { id: string; setAside: number; beforeAccountId: string | null }>(list: T[], transfers: Map<string, Part[]>) =>
    list.map((row) => ({ ...row, parts: withBefore(row.setAside, transfers.get(row.id) ?? [], row.beforeAccountId) }));
  // full: the pill reads "Full" instead of "Ready to pay", for a goal and for a debt owed to you (nothing for you to pay).
  const tag = <T extends { setAside: number; outOf: number; direction?: string; parts: Part[] }>(kind: SetAsideRow["kind"], list: T[]) =>
    list.map((row) => ({ ...row, kind, full: kind === "goal" || row.direction === "owed", ready: row.setAside >= row.outOf, toGo: Math.max(row.outOf - row.setAside, 0) }));
  // Money no longer waiting is left out: a paid-off debt and a completed installment drop out, a partly paid debt loses what was paid (never below 0). Done goals are filtered in SQL above.
  const waitingDebts = split(debtRows.filter((d) => d.paid < d.outOf), debtParts)
    .map((d) => ({ ...d, setAside: Math.max(d.setAside - d.payments, 0), parts: reduceParts(d.parts, paidFrom.get(d.id) ?? []) }));
  const rows: SetAsideRow[] = [...tag("goal", split(goalRows, goalParts)), ...tag("installment", split(installmentRows.filter((i) => !i.done), installmentParts)), ...tag("debt", waitingDebts), ...tag("bill", split(billRows, billParts))]
    .filter((row) => row.setAside > 0)
    .sort((a, b) => b.setAside - a.setAside || a.name.localeCompare(b.name));
  return { rows, total: rows.reduce((sum, row) => sum + row.setAside, 0) };
}

/** The account a form picked for its before-tracking amount: the id when it is the user's own, else null ("Not assigned"). */
export async function ownAccountId(tx: Tx, userId: string, id: string): Promise<string | null> {
  if (!id || id === "none") return null;
  const [own] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  return own?.id ?? null;
}
