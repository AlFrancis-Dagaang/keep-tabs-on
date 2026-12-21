import { and, asc, between, desc, eq, inArray } from "drizzle-orm";
import { Suspense } from "react";
import { LoadingBar } from "@/components/loading-bar";
import { PageHeader } from "@/components/page-header";
import { accounts, categories, pendingImports, transactions } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { withUser } from "@/lib/db";
import { findLookAlike } from "@/lib/money";
import { loadSetAsideItems } from "@/lib/set-aside";
import { PasteForm } from "./paste-form";
import { PendingList } from "./pending-list";

const dayMs = 86_400_000;

export default function PendingPage() {
  return (
    <>
      <PageHeader title="Pending" description="Messages waiting to become entries. Nothing here changes a balance until you confirm it." />
      <Suspense fallback={<LoadingBar />}>
        <Pending />
      </Suspense>
    </>
  );
}

async function Pending() {
  const userId = await getUserId();
  const { accountList, rows, balances, choices, setAsideItems, near } = await withUser(userId, async (tx) => {
    const rows = await tx
      .select({ id: pendingImports.id, accountId: pendingImports.accountId, date: pendingImports.date, amount: pendingImports.amount, direction: pendingImports.direction, reference: pendingImports.reference, text: pendingImports.originalText, account: accounts.name })
      .from(pendingImports).innerJoin(accounts, eq(pendingImports.accountId, accounts.id))
      .where(and(eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")))
      .orderBy(desc(pendingImports.createdAt));
    const dates = rows.map((row) => Date.parse(`${row.date}T00:00:00Z`));
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    return {
      rows,
      accountList: await tx.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.userId, userId)).orderBy(accounts.createdAt),
      balances: await loadBalances(tx, userId),
      choices: await tx.select({ id: categories.id, name: categories.name, kind: categories.kind, icon: categories.icon })
        .from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
      setAsideItems: await loadSetAsideItems(tx, userId),
      // Entries a pending row could be a copy of: its amount, within a day of any row (findLookAlike narrows it per row).
      near: rows.length === 0 ? [] : await tx
        .select({ type: transactions.type, amount: transactions.amount, date: transactions.date, accountId: transactions.accountId, toAccountId: transactions.toAccountId, payee: transactions.payee })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), inArray(transactions.amount, rows.map((row) => row.amount)), between(transactions.date, day(Math.min(...dates) - dayMs), day(Math.max(...dates) + dayMs)))),
    };
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

  return (
    <div className="grid gap-8">
      {accountList.length === 0 ? (
        <p className="rounded-xl border bg-surface p-6 text-muted-foreground">Add an account first, then paste a bank message here.</p>
      ) : (
        <PasteForm accounts={accountList} />
      )}
      <PendingList
        rows={rows.map((row) => ({ ...row, lookAlike: findLookAlike(row, near) }))}
        options={{ accounts: balances.accounts, categories: choices, today, setAsideItems }}
      />
    </div>
  );
}
