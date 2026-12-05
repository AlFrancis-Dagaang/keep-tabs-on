import { and, asc, eq, getTableColumns } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BackLink } from "@/components/back-link";
import { LoadingBar } from "@/components/loading-bar";
import { PhotoCard } from "@/components/photo-card";
import { accounts, bills, categories, debts, installments, transactionItems, transactions } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { withUser } from "@/lib/db";
import { formatDate, isLinked, setAsideOf } from "@/lib/money";
import { loadSetAsideItems } from "@/lib/set-aside";
import { getMoney } from "@/lib/settings";

import { DeleteEntry, EntryForm } from "../entry-form";

const toAccounts = alias(accounts, "to_accounts");

export default function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<LoadingBar />}>
      <Entry params={params} />
    </Suspense>
  );
}

async function Entry({ params }: { params: Promise<{ id: string }> }) {
  const money = await getMoney();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const userId = await getUserId();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const { found, items, balances, choices, setAsideItems } = await withUser(userId, async (tx) => ({
    found: (await tx
      .select({ ...getTableColumns(transactions), account: accounts.name, toAccount: toAccounts.name, category: categories.name, bill: bills.name, debt: debts.name, installment: installments.name })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountId, toAccounts.id))
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(bills, eq(transactions.billId, bills.id))
      .leftJoin(debts, eq(transactions.debtId, debts.id))
      .leftJoin(installments, eq(transactions.installmentId, installments.id))
      .where(and(eq(transactions.id, id.data), eq(transactions.userId, userId))))[0],
    items: await tx.select().from(transactionItems).where(eq(transactionItems.transactionId, id.data)).orderBy(asc(transactionItems.position)),
    balances: await loadBalances(tx, userId),
    choices: await tx.select({ id: categories.id, name: categories.name, kind: categories.kind, icon: categories.icon })
      .from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
    setAsideItems: await loadSetAsideItems(tx, userId),
  }));
  if (!found) notFound();

  const entry = { ...found, items };
  const link = setAsideOf(entry);
  const setAsideName = link && setAsideItems.find((item) => item.value === `${link.kind}:${link.id}`)?.name;
  const paid = entry.billId ? { name: entry.bill, href: `/bills/${entry.billId}` } : entry.debtId ? { name: entry.debt, href: `/debts/${entry.debtId}` } : entry.installmentId ? { name: entry.installment, href: `/installments/${entry.installmentId}` } : null;
  const transfer = entry.type === "transfer";
  const sign = { income: "+", expense: "−", transfer: "" }[entry.type];
  const where = transfer ? `${entry.account} → ${entry.toAccount ?? entry.toName}` : entry.account;
  const label = `${formatDate(entry.date)} · ${where} · ${sign}${money(entry.amount)}`;
  const kind = transfer ? (entry.goalId ? "Goal" : "Transfer") : (entry.category ?? (paid ? "Payment" : "Uncategorized"));
  const name = transfer ? kind : (entry.payee ?? paid?.name ?? kind);
  const rows: [string, React.ReactNode][] = [
    ...(transfer ? [["From", entry.account], ["To", entry.toAccount ?? entry.toName]] as [string, string | null][] : [["Account", entry.account] as [string, string]]),
    ["Category", transfer ? null : entry.category],
    ["What", entry.payee],
    ["Paid to", entry.paidTo],
    ["Note", entry.note],
    ["For", setAsideName ? `Set aside · ${setAsideName}` : transfer && entry.goalId ? "Goal" : null],
    ["Paid", paid && <Link href={paid.href} className="underline underline-offset-4">{paid.name}</Link>],
  ];
  const actions = (
    <div className="flex gap-2">
      {!isLinked(entry) && <EntryForm entry={entry} accounts={balances.accounts} categories={choices} today={today} setAsideItems={setAsideItems} />}
      <DeleteEntry id={entry.id} label={label} after="/activity" consequence={isLinked(entry) ? "The bill, installment, debt or goal goes back too, and a due date it moved rolls back." : undefined} />
    </div>
  );

  return (
    <>
      <BackLink href="/activity">Activity</BackLink>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className={`font-serif text-4xl tabular-nums ${entry.type === "income" ? "text-[#0F7A47] dark:text-[#4CC38A]" : ""}`}>{sign}{money(entry.amount)}</div>
          <h1 className="mt-1.5 text-lg font-semibold">{name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground capitalize">{entry.type}</span>
            {entry.category && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">{entry.category}</span>}
            {formatDate(entry.date)}
          </p>
        </div>
        <div className="max-md:hidden">{actions}</div>
      </div>
      <div className="grid items-start gap-4 md:grid-cols-[1.1fr_1fr] md:gap-5">
        <PhotoCard id={entry.id} photo={entry.photo} label={label} />
        <div className="grid gap-4">
          <dl className="overflow-hidden rounded-2xl border bg-surface">
            {rows.filter(([, value]) => value).map(([term, value]) => (
              <div key={term} className="flex justify-between gap-3 border-b px-4 py-3 text-sm last:border-0">
                <dt className="text-muted-foreground">{term}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {items.length > 0 && (
            <div className="overflow-hidden rounded-2xl border bg-surface">
              <h2 className="border-b px-4 py-3 text-sm font-medium">{items.length} items</h2>
              <ul>
                {items.map((item) => <li key={item.id} className="flex justify-between gap-3 border-b px-4 py-3 text-sm last:border-0"><span>{item.name}</span><span className="tabular-nums">{money(item.amount)}</span></li>)}
              </ul>
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 md:hidden [&>div>*]:flex-1">{actions}</div>
    </>
  );
}
