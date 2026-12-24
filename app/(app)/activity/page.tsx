import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lte, min, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { cn } from "cn";
import { ArrowLeftRight, Camera, Image as ImageIcon, List, Search, X } from "lucide-react";
import { CategoryIcon } from "@/components/category-icon";
import { HeroBlock } from "@/components/hero-block";
import { IconCard, Tile } from "@/components/icon-card";
import { EntryDate } from "@/components/entry-date";
import { LinkRow } from "@/components/link-row";
import { LoadingBar } from "@/components/loading-bar";
import { MonthPicker } from "@/components/month-picker";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { PhotoGrid } from "@/components/photo-grid";
import { RowActions } from "@/components/row-actions";
import { TypeFilter } from "@/components/type-filter";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { accounts, categories, pendingImports, transactionItems, transactions, type Transaction } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { loadSetAsideItems } from "@/lib/set-aside";
import { withUser } from "@/lib/db";
import { formatDate, isLinked, likePattern, monthRange, outsideNetWorth, parseRange, periodTotals, setAsideOf } from "@/lib/money";

import { DeleteEntry, EntryForm } from "./entry-form";
import { getMoney } from "@/lib/settings";

const types: Transaction["type"][] = ["income", "expense", "transfer"];
const PER_PAGE = 25;
const PHOTOS_PER_PAGE = 36;
const toAccounts = alias(accounts, "to_accounts");

type Search = Promise<{ type?: string; from?: string; to?: string; all?: string; q?: string; page?: string; view?: string }>;
type Item = { name: string; amount: number };
type Money = (centavos: number) => string;
type Row = Pick<Transaction, "type" | "payee" | "paidTo" | "note" | "toName" | "billId" | "debtId" | "goalId" | "installmentId" | "setAsideBillId" | "setAsideDebtId" | "setAsideGoalId" | "setAsideInstallmentId" | "received"> & { source: "paste" | "gmail" | null; id: string; date: string; amount: number; photo: string | null; items: Item[]; setAsideName?: string | null; account: string; toAccount: string | null; category: string | null; categoryIcon: string | null };

// The parts of a grouped expense, opened by a click on "N items".
function Members({ items, money }: { items: Item[]; money: Money }) {
  return (
    <details>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground md:min-h-0">{items.length} items</summary>
      <ul className="grid gap-1 pb-1 text-sm text-muted-foreground">
        {items.map((item, i) => <li key={i} className="flex justify-between gap-3"><span>{item.name}</span><span className="tabular-nums">{money(item.amount)}</span></li>)}
      </ul>
    </details>
  );
}

const sourceLabel = { gmail: "From email", paste: "From a pasted message" };
const dash = <span className="text-muted-foreground">—</span>;
const note = { head: "Note", cell: (row: Row) => <TableCell data-label={row.note ? "Note" : undefined} className="text-muted-foreground">{row.note}</TableCell> };
// Money received from someone has no category, so its name says who it came from.
const receivedFrom = (row: Row) => (row.received && row.payee && !row.category ? `Received from ${row.payee}` : null);
const categoryName = (row: Row) =>
  row.type === "transfer" ? (row.goalId ? "Goal" : "Transfer") : (row.category ?? (row.billId ? "Bill" : row.debtId ? "Debt" : row.installmentId ? "Installment" : "Uncategorized"));
// The payee (the source, on income) is the row's name and the category sits under it; with no payee the category is the name, as on the phone cards.
const details = {
  head: "Details",
  cell: (row: Row, money: Money) => (
    <TableCell data-label="Details">
      <span className={cn("block", !row.payee && categoryName(row) === "Uncategorized" && "text-muted-foreground")}>
        <Link href={`/activity/${row.id}`} className="hover:underline">{receivedFrom(row) ?? row.payee ?? categoryName(row)}</Link>
        {row.paidTo && <span className="text-muted-foreground"> · To {row.paidTo}</span>}
        {row.photo && <Camera className="ml-2 inline size-4 align-text-bottom text-muted-foreground" role="img" aria-label="Has a photo" />}
      </span>
      {(row.payee || row.received || row.source) && <span className="block text-sm text-muted-foreground">{[row.received && "Received", row.payee && categoryName(row), row.source && sourceLabel[row.source]].filter(Boolean).join(" · ")}</span>}
      {row.items.length > 0 && <Members items={row.items} money={money} />}
    </TableCell>
  ),
};
const account = { head: "Account", cell: (row: Row) => <TableCell data-label="Account">{row.type === "transfer" ? `${row.account} → ${row.toAccount ?? row.toName}` : row.account}</TableCell> };
// Only the columns that fit the type; "All" mixes the three, so it keeps one shared set.
const columns: Record<"all" | Transaction["type"], { head: string; cell: (row: Row, money: Money) => React.ReactNode }[]> = {
  all: [details, account, note],
  expense: [details, account, note],
  income: [details, account, note],
  transfer: [
    { head: "From", cell: (row) => <TableCell data-label="From">{row.account}</TableCell> },
    { head: "To", cell: (row) => <TableCell data-label="To">{row.toAccount ?? row.toName}</TableCell> },
    { head: "For", cell: (row) => <TableCell data-label="For">{row.goalId ? "Goal" : row.setAsideName ? `Set aside · ${row.setAsideName}` : dash}</TableCell> },
    note,
  ],
};

export default function ActivityPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<LoadingBar />}>
      <Activity searchParams={searchParams} />
    </Suspense>
  );
}

async function Activity({ searchParams }: { searchParams: Search }) {
  const money = await getMoney();
  const userId = await getUserId();
  const search = await searchParams;
  const type = types.find((t) => t === search.type);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const explicit = parseRange(search.from, search.to);
  const all = search.all === "1";
  const q = search.q?.trim() || undefined;
  const photos = search.view === "photos";
  // No range in the URL means today; all=1 is how "All dates" is asked for, and the Photos view starts there too.
  const { from, to } = explicit.from || explicit.to ? explicit : all || photos ? {} : { from: today, to: today };
  const where = and(eq(transactions.userId, userId), type && eq(transactions.type, type), from ? gte(transactions.date, from) : undefined, to ? lte(transactions.date, to) : undefined, q ? or(ilike(transactions.payee, likePattern(q)), ilike(transactions.note, likePattern(q)), ilike(categories.name, likePattern(q)), sql`"transactions"."id" in (select "transaction_id" from "transaction_items" where "name" ilike ${likePattern(q)})`) : undefined);
  // Photos is the same list narrowed to entries with a picture, 36 a page.
  const shown = photos ? and(where, isNotNull(transactions.photo)) : where;
  const per = photos ? PHOTOS_PER_PAGE : PER_PAGE;
  const { balances, choices, earliest, rows: found, setAsideItems, dayTotals, matching, page, parts } = await withUser(userId, async (tx) => {
    const [{ n: matching }] = await tx.select({ n: count() }).from(transactions).leftJoin(categories, eq(transactions.categoryId, categories.id)).where(shown);
    // An out-of-range page shows the last one.
    const page = Math.min(Math.max(Math.floor(Number(search.page)) || 1, 1), Math.max(Math.ceil(matching / per), 1));
    const rows = await tx
      .select({
        id: transactions.id, type: transactions.type, accountId: transactions.accountId, toAccountId: transactions.toAccountId, categoryId: transactions.categoryId, amount: transactions.amount, date: transactions.date, createdAt: transactions.createdAt, payee: transactions.payee, received: transactions.received,
        note: transactions.note, photo: transactions.photo, toName: transactions.toName, paidTo: transactions.paidTo,
        source: pendingImports.source, account: accounts.name, toAccount: toAccounts.name, category: categories.name, categoryIcon: categories.icon, billId: transactions.billId, debtId: transactions.debtId, goalId: transactions.goalId, installmentId: transactions.installmentId,
        setAsideBillId: transactions.setAsideBillId, setAsideDebtId: transactions.setAsideDebtId, setAsideGoalId: transactions.setAsideGoalId, setAsideInstallmentId: transactions.setAsideInstallmentId,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountId, toAccounts.id))
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .leftJoin(pendingImports, eq(pendingImports.entryId, transactions.id))
      .where(shown)
      .orderBy(desc(transactions.date), desc(transactions.createdAt))
      .limit(per).offset((page - 1) * per);
    // A day can straddle two pages, so its subtotal is summed over the whole day, not the rows shown.
    const dayTotals = !rows.length || photos ? [] : await tx
      .select({ date: transactions.date, type: transactions.type, received: transactions.received, sum: sql<number>`coalesce(sum(${transactions.amount}), 0)::float8`, n: count() })
      .from(transactions).leftJoin(categories, eq(transactions.categoryId, categories.id))
      .where(and(where, inArray(transactions.date, [...new Set(rows.map((row) => row.date))])))
      .groupBy(transactions.date, transactions.type, transactions.received);
    const parts = !rows.length || photos ? [] : await tx.select().from(transactionItems).where(inArray(transactionItems.transactionId, rows.map((row) => row.id))).orderBy(asc(transactionItems.position));
    return {
      balances: await loadBalances(tx, userId),
      choices: await tx.select({ id: categories.id, name: categories.name, kind: categories.kind, icon: categories.icon })
        .from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
      setAsideItems: await loadSetAsideItems(tx, userId),
      earliest: (await tx.select({ date: min(transactions.date) }).from(transactions).where(eq(transactions.userId, userId)))[0].date,
      rows, dayTotals, matching, page, parts,
    };
  });
  const rows = found.map((row) => {
    const link = setAsideOf(row);
    return { ...row, items: parts.filter((part) => part.transactionId === row.id), setAsideName: link && setAsideItems.find((item) => item.value === `${link.kind}:${link.id}`)?.name };
  });
  const isToday = from === today && to === today;
  const typeHref = (t?: string, withQ = true, view = photos) => {
    const query = new URLSearchParams({ ...(t && { type: t }), ...(explicit.from && { from: explicit.from }), ...(explicit.to && { to: explicit.to }), ...(all && { all: "1" }), ...(view && { view: "photos" }), ...(withQ && q && { q }) }).toString();
    return query ? `/activity?${query}` : "/activity";
  };
  const pageHref = (n: number) => {
    const href = typeHref(type);
    return n > 1 ? `${href}${href.includes("?") ? "&" : "?"}page=${n}` : href;
  };
  const cols = columns[type ?? "all"];
  const grid = periodTotals(balances.entries, today, outsideNetWorth(balances.accounts));
  const dayLine = (day: string) => {
    const own = dayTotals.filter((d) => d.date === day);
    const parts = ([["expense", "Spent", "−", false], ["income", "Income", "", false], ["income", "Received", "", true], ["transfer", "Moved", "", false]] as const).flatMap(([t, label, sign, received]) => {
      const found = own.find((d) => d.type === t && d.received === received);
      return found ? [`${label} ${sign}${money(found.sum)}`] : [];
    });
    return `${own.reduce((sum, d) => sum + d.n, 0)} ${own.reduce((sum, d) => sum + d.n, 0) === 1 ? "entry" : "entries"} · ${parts.join(" · ")}`;
  };
  // The hero figure comes from all entries in the range, whatever the type filter shows.
  const inRange = balances.entries.filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to));
  const total = (t: Transaction["type"]) => inRange.filter((entry) => entry.type === t && !entry.received).reduce((sum, entry) => sum + entry.amount, 0);
  const monthName = from && monthRange(`${from.slice(0, 8)}01`).to === to && from.endsWith("-01") ? new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${from}T00:00:00Z`)) : undefined;
  const heroLabel = monthName ? `Spent in ${monthName}` : isToday ? "Spent today" : from || to ? "Spent in this range" : "Spent, all dates";
  const days = [...new Set(rows.map((row) => row.date))];
  const monthTitle = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  // Rows arrive newest first, so a month's tiles are already together.
  const photoGroups = photos ? rows.reduce<{ heading: string; tiles: { id: string; version: string; caption: string; amount: string; day: string }[] }[]>((groups, row) => {
    const heading = monthTitle.format(new Date(`${row.date.slice(0, 7)}-01T00:00:00Z`));
    const tile = { id: row.id, version: row.photo!.slice(-10), caption: row.payee ?? categoryName(row), amount: `${{ income: "+", expense: "−", transfer: "" }[row.type]}${money(row.amount)}`, day: formatDate(row.date) };
    if (groups.at(-1)?.heading === heading) groups.at(-1)!.tiles.push(tile);
    else groups.push({ heading, tiles: [tile] });
    return groups;
  }, []) : [];

  return (
    <>
      {balances.accounts.length > 0 && <HeroBlock className="mb-4" top={<span>Activity</span>} label={heroLabel} value={money(total("expense"))} chip={`Income ${money(total("income"))}`} />}
      <PageHeader title="Activity" description="Income, expenses and transfers." hideOnPhone={balances.accounts.length > 0}>
        {balances.accounts.length > 0 && <EntryForm accounts={balances.accounts} categories={choices} today={today} setAsideItems={setAsideItems} />}
      </PageHeader>
      {balances.accounts.length === 0 ? (
        <p className="rounded-xl border bg-surface p-6 text-muted-foreground">
          Add an account first in <Link href="/accounts" className="underline">Accounts</Link>, then log what comes in and goes out.
        </p>
      ) : (
        <>
          {/* Desktop only: phones have the hero. Always all three periods, whatever the filters say. */}
          <div className="mb-4 hidden overflow-hidden rounded-xl border bg-surface md:grid md:grid-cols-[7rem_repeat(3,1fr)]">
            {["", "Today", "This month", "All time"].map((head) => <div key={head} className="bg-secondary px-4 py-2 text-right text-xs tracking-wide text-muted-foreground uppercase first:text-left">{head}</div>)}
            {([["expense", "Expense", "−"], ["income", "Income", ""], ["received", "Received", ""], ["transfer", "Transfer", ""]] as const).map(([t, label, sign]) => (
              <Fragment key={t}>
                <div className="border-t px-4 py-3 text-sm font-medium">{label}</div>
                {([grid.today, grid.month, grid.all] as const).map((period, i) => (
                  <div key={i} className="border-t px-4 py-3 text-right">
                    <div className="font-serif text-xl tabular-nums">{period[t].sum ? sign : ""}{money(period[t].sum)}</div>
                    <div className="text-xs text-muted-foreground">{period[t].count} {period[t].count === 1 ? "entry" : "entries"}</div>
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
          <div className="mb-4 flex flex-wrap gap-2 max-md:[&>button]:flex-1">
            <TypeFilter
              label="Change view" prefix="View: " className="order-last max-md:basis-full! md:ml-auto"
              items={[{ label: "List", href: typeHref(type, true, false), current: !photos, icon: <List /> }, { label: "Photos", href: typeHref(type, true, true), current: photos, icon: <ImageIcon /> }]}
            />
            <form action="/activity" role="search" className="relative w-full md:w-64">
              {type && <input type="hidden" name="type" value={type} />}
              {explicit.from && <input type="hidden" name="from" value={explicit.from} />}
              {explicit.to && <input type="hidden" name="to" value={explicit.to} />}
              {all && <input type="hidden" name="all" value="1" />}
              {photos && <input type="hidden" name="view" value="photos" />}
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" name="q" defaultValue={q} aria-label="Search entries" placeholder="Search payee, note or category" className="pr-10 pl-9 max-md:h-11" />
              {q && <Link href={typeHref(type, false)} aria-label="Clear search" className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"><X className="size-4" /></Link>}
            </form>
            <TypeFilter items={[undefined, ...types].map((t) => ({ label: t ?? "All types", href: typeHref(t), current: t === type }))} />
            <MonthPicker path="/activity" today={today} min={earliest ?? today} from={from} to={to} keep={{ ...(type && { type }), ...(q && { q }), ...(photos && { view: "photos" }) }} defaultsToToday={!photos} />
          </div>
          {rows.length === 0 ? (
            <p className="rounded-xl border bg-surface p-6 text-muted-foreground">
              {photos ? "No photos here. Add a photo to an entry and it shows up here. Try All types or a wider date range." : q ? `No ${type ? `${type} ` : ""}entries match “${q}”${isToday ? " today" : from || to ? " in this range" : ""}.` : isToday ? `No ${type ? `${type} ` : ""}entries today. Log one with Add entry.` : from || to ? `No ${type ? `${type} ` : ""}entries in this range.` : type ? `No ${type} entries yet. Log one with Add entry.` : "No entries yet. Log one with Add entry."}
            </p>
          ) : photos ? (
            <>
              <PhotoGrid groups={photoGroups} />
              <Pager page={page} pages={Math.ceil(matching / per)} total={matching} per={per} href={pageHref} />
            </>
          ) : (
            <>
            <div className="grid gap-4 md:hidden">
              {days.map((day) => (
                <section key={day} className="grid gap-2">
                  <h2 className="text-sm font-medium text-muted-foreground">{day === today ? "Today" : formatDate(day)}</h2>
                  {rows.filter((row) => row.date === day).map((row) => {
                    const where = row.type === "transfer" ? `${row.account} → ${row.toAccount ?? row.toName}` : row.account;
                    const sign = { income: "+", expense: "−", transfer: "" }[row.type];
                    const name = row.type === "transfer" ? (row.goalId ? "Goal" : "Transfer") : (receivedFrom(row) ?? row.payee ?? row.category ?? (row.billId ? "Bill" : row.debtId ? "Debt" : row.installmentId ? "Installment" : "Uncategorized"));
                    return (
                      <IconCard
                        key={row.id}
                        tone={row.type === "income" ? "income" : undefined}
                        icon={row.type === "transfer" ? <Tile><ArrowLeftRight className="size-5" /></Tile> : <CategoryIcon icon={row.categoryIcon} size={42} />}
                        title={name}
                        sub={[row.received ? "Received" : null, row.category && row.payee ? row.category : null, where, row.note, row.source && sourceLabel[row.source]].filter(Boolean).join(" · ")}
                        amount={`${sign}${money(row.amount)}`}
                        href={`/activity/${row.id}`}
                        chevron
                        dot={!!row.photo}
                        actions={
                          <RowActions
                            items={[
                              { label: "Edit", node: !isLinked(row) && <EntryForm entry={row} accounts={balances.accounts} categories={choices} today={today} setAsideItems={setAsideItems} /> },
                              { label: "Remove", node: <DeleteEntry id={row.id} label={`${formatDate(row.date)} · ${where} · ${sign}${money(row.amount)}`} consequence={isLinked(row) ? "The bill, installment, debt or goal goes back too, and a due date it moved rolls back." : undefined} /> },
                            ]}
                          />
                        }
                      >
                        {row.items.length > 0 && <Members items={row.items} money={money} />}
                      </IconCard>
                    );
                  })}
                </section>
              ))}
            </div>
            <div className="hidden rounded-xl border bg-surface md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Date</TableHead>
                    {cols.map((col) => <TableHead key={col.head}>{col.head}</TableHead>)}
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, i) => {
                    const where = row.type === "transfer" ? `${row.account} → ${row.toAccount ?? row.toName}` : row.account;
                    const sign = { income: "+", expense: "−", transfer: "" }[row.type];
                    return (
                      <Fragment key={row.id}>
                      {row.date !== rows[i - 1]?.date && (
                        <TableRow className="bg-secondary hover:bg-secondary">
                          <TableCell colSpan={cols.length + 3} className="pl-4 text-sm text-muted-foreground"><span className="font-medium text-foreground">{row.date === today ? "Today" : formatDate(row.date)}</span> · {dayLine(row.date)}</TableCell>
                        </TableRow>
                      )}
                      <LinkRow href={`/activity/${row.id}`}>
                        <TableCell className="pl-4 tabular-nums"><EntryDate date={row.date} today={today} loggedAt={row.createdAt} />
                        </TableCell>
                        {cols.map((col) => <Fragment key={col.head}>{col.cell(row, money)}</Fragment>)}
                        <TableCell data-card="end" className="text-right tabular-nums">{sign}{money(row.amount)}</TableCell>
                        <TableCell data-card="actions" className="pr-4 text-right">
                          <RowActions
                            items={[
                              { label: "Edit", node: !isLinked(row) && <EntryForm entry={row} accounts={balances.accounts} categories={choices} today={today} setAsideItems={setAsideItems} /> },
                              { label: "Remove", node: <DeleteEntry id={row.id} label={`${formatDate(row.date)} · ${where} · ${sign}${money(row.amount)}`} consequence={isLinked(row) ? "The bill, installment, debt or goal goes back too, and a due date it moved rolls back." : undefined} /> },
                            ]}
                          />
                        </TableCell>
                      </LinkRow>
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <Pager page={page} pages={Math.ceil(matching / PER_PAGE)} total={matching} per={PER_PAGE} href={pageHref} />
            </>
          )}
        </>
      )}
    </>
  );
}
