import { desc, eq, and } from "drizzle-orm";
import { Suspense } from "react";
import { LoadingBar } from "@/components/loading-bar";
import { PageHeader } from "@/components/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { accounts, pendingImports } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { formatDate } from "@/lib/money";
import { getMoney } from "@/lib/settings";
import { PasteForm } from "./paste-form";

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
  const money = await getMoney();
  const userId = await getUserId();
  const { accountList, rows } = await withUser(userId, async (tx) => ({
    accountList: await tx.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.userId, userId)).orderBy(accounts.createdAt),
    rows: await tx
      .select({ id: pendingImports.id, date: pendingImports.date, amount: pendingImports.amount, direction: pendingImports.direction, reference: pendingImports.reference, text: pendingImports.originalText, account: accounts.name })
      .from(pendingImports).innerJoin(accounts, eq(pendingImports.accountId, accounts.id))
      .where(and(eq(pendingImports.userId, userId), eq(pendingImports.status, "pending")))
      .orderBy(desc(pendingImports.createdAt)),
  }));

  return (
    <div className="grid gap-8">
      {accountList.length === 0 ? (
        <p className="rounded-xl border bg-surface p-6 text-muted-foreground">Add an account first, then paste a bank message here.</p>
      ) : (
        <PasteForm accounts={accountList} />
      )}
      {rows.length === 0 ? (
        <p className="rounded-xl border bg-surface p-6 text-muted-foreground">Nothing pending. Paste a bank message above to add one.</p>
      ) : (
        <div className="rounded-xl border bg-surface max-md:border-0 max-md:bg-transparent">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Date</TableHead>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="pr-4">Message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="pl-4 align-top">{formatDate(row.date)}</TableCell>
                  <TableCell data-label="Account" className="align-top">{row.account}</TableCell>
                  <TableCell data-card="end" className="text-right font-medium whitespace-nowrap tabular-nums align-top">{row.direction === "in" ? "+" : "−"}{money(row.amount)}</TableCell>
                  <TableCell data-label="Reference" className="align-top break-all">{row.reference ?? "None"}</TableCell>
                  <TableCell data-label="Message" className="max-w-md pr-4 align-top text-sm whitespace-pre-wrap text-muted-foreground">{row.text}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
