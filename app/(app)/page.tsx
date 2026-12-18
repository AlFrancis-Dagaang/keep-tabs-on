import { and, asc, desc, eq, gt, isNull, sql, sum } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { ArrowLeftRight, HandCoins, Receipt, Target } from "lucide-react";
import { AccountIcon } from "@/components/account-icon";
import { CategoryIcon } from "@/components/category-icon";
import { HeroBlock } from "@/components/hero-block";
import { IconCard, Tile } from "@/components/icon-card";
import { EntryDate } from "@/components/entry-date";
import { LoadingBar } from "@/components/loading-bar";
import { PageHeader } from "@/components/page-header";
import { PixelBar } from "@/components/pixel-bar";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { accounts, bills, categories, debts, goals, transactions } from "@/db/schema";
import { getFirstName, getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { withUser } from "@/lib/db";
import { goalSetAside } from "@/lib/set-aside";
import { billsDueSoon, billStatus, directionLabels, formatDate, manilaMonth, monthChange, monthRange, monthTotals, netWorth, netWorthCheck, outsideNetWorth, previousMonth, progressBlocks } from "@/lib/money";
import { getMoney } from "@/lib/settings";


const toAccounts = alias(accounts, "to_accounts");

export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Your money at a glance." hideOnPhone />
      <Suspense fallback={<LoadingBar />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  const money = await getMoney();
  const userId = await getUserId();
  const firstName = await getFirstName();
  // shortcut: the bills, goals and debts queries are copies of their pages' queries; move them to lib/ if a third page needs them.
  const data = await withUser(userId, async (tx) => ({
    balances: await loadBalances(tx, userId),
    bills: await tx
      .select({ id: bills.id, name: bills.name, amount: bills.amount, nextDueDate: bills.nextDueDate, paid: sum(transactions.amount).mapWith(Number) })
      .from(bills)
      .leftJoin(transactions, and(eq(transactions.billId, bills.id), gt(transactions.createdAt, bills.cycleStart)))
      .where(eq(bills.userId, userId))
      .groupBy(bills.id)
      .orderBy(asc(bills.nextDueDate), asc(bills.createdAt)),
    goals: await tx
      .select({
        id: goals.id, name: goals.name, target: goals.target,
        saved: goalSetAside,
      })
      .from(goals)
      .where(and(eq(goals.userId, userId), isNull(goals.doneAt)))
      .orderBy(asc(goals.deadline), asc(goals.createdAt))
      .limit(5),
    debts: await tx
      .select({
        id: debts.id, name: debts.name, direction: debts.direction, total: debts.total,
        paid: sql<number>`${debts.paidBefore} + coalesce(sum(${transactions.amount}), 0)`.mapWith(Number),
      })
      .from(debts)
      .leftJoin(transactions, eq(transactions.debtId, debts.id))
      .where(eq(debts.userId, userId))
      .groupBy(debts.id)
      .orderBy(asc(debts.deadline), asc(debts.createdAt))
      .limit(5),
    recent: await tx
      .select({
        id: transactions.id, type: transactions.type, amount: transactions.amount, date: transactions.date, payee: transactions.payee,
        account: accounts.name, toAccount: toAccounts.name, toName: transactions.toName, category: categories.name, categoryIcon: categories.icon,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .leftJoin(toAccounts, eq(transactions.toAccountId, toAccounts.id))
      .leftJoin(categories, eq(transactions.categoryId, categories.id))
      .where(eq(transactions.userId, userId))
      .orderBy(desc(transactions.date), desc(transactions.createdAt))
      .limit(5),
  }));

  if (data.balances.accounts.length === 0) {
    return (
      <p className="rounded-xl border bg-surface p-6 text-muted-foreground">
        Add your first account in <Link href="/accounts" className="underline">Accounts</Link>, like your bank, GCash or cash on hand. Everything else builds on it.
      </p>
    );
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const month = manilaMonth(new Date());
  const thisMonth = new URLSearchParams(monthRange(month)).toString();
  const outside = outsideNetWorth(data.balances.accounts);
  const { income, spent } = monthTotals(month, data.balances.entries, outside);
  const dueSoon = billsDueSoon(data.bills.map((bill) => ({ ...bill, paid: bill.paid ?? 0 })), today);
  const last = monthTotals(previousMonth(month), data.balances.entries, outside);

  const incomeChange = monthChange(income, last.income);
  const spentChange = monthChange(spent, last.spent);
  const { off } = netWorthCheck(month, data.balances.accounts, data.balances.entries, outside);
  const counted = data.balances.accounts.filter((account) => account.includeInNetWorth).length;

  return (
    <div className="grid gap-8">
      {off !== 0 && <p className="text-sm font-medium text-destructive">Net worth is off by {money(Math.abs(off))} this month</p>}
      <div className="md:hidden">
        <HeroBlock className="pb-14" top={<span>{firstName ? `Hello, ${firstName}` : "Overview"}</span>} label="Net worth" value={money(netWorth(data.balances.accounts))} chip={`Across ${counted} ${counted === 1 ? "account" : "accounts"}`} />
        <div className="relative -mt-9 grid grid-cols-2 gap-3">
          <Card href={`/activity?type=income&${thisMonth}`} label="Income" value={money(income)} note={changeNote(incomeChange)} />
          <Card href={`/activity?type=expense&${thisMonth}`} label="Spent" value={money(spent)} note={changeNote(spentChange)} />
        </div>
        <div className="mt-6 grid gap-6">
          <Section title="Upcoming bills" href="/bills" empty={data.bills.length === 0 && "No bills yet. Add rent, internet or a subscription in Recurring bills."}>
            <div className="grid gap-2">
              {data.bills.slice(0, 5).map((bill) => {
                const status = billStatus(bill.nextDueDate, today);
                return (
                  <IconCard key={bill.id} href={`/bills/${bill.id}`} icon={<Tile tone={status === "overdue" ? "warning" : undefined}><Receipt className="size-5" /></Tile>} title={bill.name}
                    sub={`${formatDate(bill.nextDueDate)} · ${{ overdue: "Overdue", soon: "Due soon", upcoming: "Upcoming" }[status]}`} amount={money(bill.amount - (bill.paid ?? 0))} amountSub="left" />
                );
              })}
            </div>
          </Section>
          <Section title="Accounts" href="/accounts">
            <div className="grid gap-2">
              {data.balances.accounts.map((account) => (
                <IconCard key={account.id} href={`/accounts/${account.id}`} icon={<Tile><AccountIcon icon={account.icon} name={account.name} /></Tile>} title={account.name} amount={money(account.balance)} />
              ))}
            </div>
          </Section>
          <Section title="Goals" href="/goals" empty={data.goals.length === 0 && "No goals yet. Create one in Goals: an emergency fund, a trip, a new phone."}>
            <div className="grid gap-2">
              {data.goals.map((goal) => (
                <PhoneProgress key={goal.id} href={`/goals/${goal.id}`} icon={<Target className="size-5" />} name={goal.name} done={goal.saved} total={goal.target} verb="saved" />
              ))}
            </div>
          </Section>
          <Section title="Debts" href="/debts" empty={data.debts.length === 0 && "No debts. Add money you owe, or money owed to you, in Debts."}>
            <div className="grid gap-2">
              {data.debts.map((debt) => (
                <PhoneProgress key={debt.id} href={`/debts/${debt.id}`} icon={<HandCoins className="size-5" />} name={debt.name} tag={directionLabels[debt.direction]} done={debt.paid} total={debt.total} verb={debt.direction === "owed" ? "received" : "paid"} />
              ))}
            </div>
          </Section>
          <Section title="Recent activity" href="/activity?all=1" empty={data.recent.length === 0 && "No entries yet. Log what comes in and goes out with Add entry in Activity."}>
            <div className="grid gap-2">
              {data.recent.map((row) => (
                <IconCard key={row.id} tone={row.type === "income" ? "income" : undefined}
                  icon={row.type === "transfer" ? <Tile><ArrowLeftRight className="size-5" /></Tile> : <CategoryIcon icon={row.categoryIcon} size={42} />}
                  title={row.payee ?? row.category ?? (row.type === "transfer" ? "Transfer" : "—")}
                  sub={`${formatDate(row.date)} · ${row.type === "transfer" ? `${row.account} → ${row.toAccount ?? row.toName}` : row.account}`}
                  amount={`${{ income: "+", expense: "−", transfer: "" }[row.type]}${money(row.amount)}`} />
              ))}
            </div>
          </Section>
        </div>
      </div>

      <div className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-4">
        <Card href="/accounts" label="Net worth" value={money(netWorth(data.balances.accounts))} note={`Across ${counted} ${counted === 1 ? "account" : "accounts"}`} />
        <Card href={`/activity?type=income&${thisMonth}`} label="Income this month" value={money(income)} note={changeNote(incomeChange)} />
        <Card href={`/activity?type=expense&${thisMonth}`} label="Spent this month" value={money(spent)} note={changeNote(spentChange)}>
          {income > 0 && (
            <PixelBar blocks={progressBlocks(spent, income)} over={spent > income} label={`${money(spent)} spent of ${money(income)} income this month`} />
          )}
        </Card>
        <Card href="/bills" label="Bills due in 7 days" value={money(dueSoon.left)} note={`${dueSoon.count} ${dueSoon.count === 1 ? "bill" : "bills"}`} />
      </div>

      <div className="hidden gap-8 md:grid lg:grid-cols-[1fr_1.3fr_1fr]">
        <Section title="Accounts" href="/accounts">
          <MiniTable>
            {data.balances.accounts.map((account) => (
              <TableRow key={account.id} className="relative">
                <TableCell className="pl-4 max-md:flex-1">
                  <span className="flex items-center gap-2">
                    <AccountIcon icon={account.icon} name={account.name} />
                    <Link href={`/accounts/${account.id}`} className="font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">{account.name}</Link>
                  </span>
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums max-md:shrink-0 max-md:whitespace-nowrap">{money(account.balance)}</TableCell>
              </TableRow>
            ))}
          </MiniTable>
        </Section>

        <Section title="Upcoming bills" href="/bills" empty={data.bills.length === 0 && "No bills yet. Add rent, internet or a subscription in Recurring bills."}>
          <MiniTable>
            {data.bills.slice(0, 5).map((bill) => {
              const status = billStatus(bill.nextDueDate, today);
              return (
                <TableRow key={bill.id}>
                  <TableCell className="pl-4 font-medium">{bill.name}</TableCell>
                  <TableCell className="tabular-nums">
                    {formatDate(bill.nextDueDate)}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${status === "overdue" ? "bg-primary text-primary-foreground" : "bg-secondary"}`}>
                      {{ overdue: "Overdue", soon: "Due soon", upcoming: "Upcoming" }[status]}
                    </span>
                  </TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{money(bill.amount - (bill.paid ?? 0))} left</TableCell>
                </TableRow>
              );
            })}
          </MiniTable>
        </Section>

        <Section title="Goals" href="/goals" empty={data.goals.length === 0 && "No goals yet. Create one in Goals: an emergency fund, a trip, a new phone."}>
          <MiniTable>
            {data.goals.map((goal) => (
              <ProgressRow key={goal.id} href={`/goals/${goal.id}`} name={goal.name} done={goal.saved} total={goal.target} verb="saved" />
            ))}
          </MiniTable>
        </Section>

        <Section title="Debts" href="/debts" empty={data.debts.length === 0 && "No debts. Add money you owe, or money owed to you, in Debts."}>
          <MiniTable>
            {data.debts.map((debt) => (
              <ProgressRow key={debt.id} href={`/debts/${debt.id}`} name={debt.name} tag={directionLabels[debt.direction]} done={debt.paid} total={debt.total} verb={debt.direction === "owed" ? "received" : "paid"} />
            ))}
          </MiniTable>
        </Section>

        <Section className="lg:col-span-2" title="Recent activity" href="/activity?all=1" empty={data.recent.length === 0 && "No entries yet. Log what comes in and goes out with Add entry in Activity."}>
          <MiniTable>
            {data.recent.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4 tabular-nums max-md:shrink-0"><EntryDate date={row.date} today={today} /></TableCell>
                <TableCell className="max-md:flex-1">
                  {row.payee ?? row.category ?? <span className="text-muted-foreground">—</span>}
                  <div className="text-sm text-muted-foreground">{row.type === "transfer" ? `${row.account} → ${row.toAccount ?? row.toName}` : row.account}</div>
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums max-md:shrink-0 max-md:whitespace-nowrap">{{ income: "+", expense: "−", transfer: "" }[row.type]}{money(row.amount)}</TableCell>
              </TableRow>
            ))}
          </MiniTable>
        </Section>
      </div>
    </div>
  );
}

/** "↑ 12% vs last month"; nothing when last month had no figure to compare with. */
function changeNote(change: number | null) {
  return change === null ? undefined : `${change >= 0 ? "↑" : "↓"} ${Math.abs(change)}% vs last month`;
}

// Equal-height cards: the note sits at the bottom, so a card without a bar leaves no gap.
function Card({ href, label, value, note, children }: { href: string; label: string; value: string; note?: string; children?: ReactNode }) {
  return (
    <Link href={href} className="flex flex-col rounded-xl border bg-surface p-4 hover:bg-accent">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="font-serif text-xl tabular-nums">{value}</div>
      {children && <div className="mt-2">{children}</div>}
      <div className="mt-auto min-h-5 pt-1 text-sm text-muted-foreground">{note}</div>
    </Link>
  );
}

function Section({ title, href, empty, className, children }: { title: string; href: string; empty?: string | false; className?: string; children: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col ${className ?? ""}`}>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="font-serif text-xl">{title}</h2>
        <Link href={href} className="text-sm text-muted-foreground underline-offset-4 hover:underline">View all</Link>
      </div>
      {empty ? <p className="rounded-xl border bg-surface p-6 text-muted-foreground">{empty}</p> : children}
    </section>
  );
}

function MiniTable({ children }: { children: ReactNode }) {
  return (
    <div className="flex-1 rounded-xl border bg-surface">
      <Table list>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

// The name's link stretches over the row, like the Goals and Debts lists.
async function ProgressRow({ href, name, tag, done, total, verb }: { href: string; name: string; tag?: string; done: number; total: number; verb: string }) {
  const money = await getMoney();
  return (
    <TableRow className="relative">
      <TableCell className="px-4 whitespace-normal [overflow-wrap:anywhere]">
        <Link href={href} className="font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">{name}</Link>
        {tag && <div className="text-sm text-muted-foreground">{tag}</div>}
        <div className="mt-1.5">
          <PixelBar blocks={progressBlocks(done, total)} label={`${name}: ${money(done)} of ${money(total)} ${verb}`} />
        </div>
        <div className="mt-1 text-sm text-muted-foreground tabular-nums">{money(done)} of {money(total)} {verb} · {Math.min(100, Math.floor((done * 100) / total))}%</div>
      </TableCell>
    </TableRow>
  );
}

// A phone card for a goal or debt: the pixel bar sits under the name.
async function PhoneProgress({ href, icon, name, tag, done, total, verb }: { href: string; icon: ReactNode; name: string; tag?: string; done: number; total: number; verb: string }) {
  const money = await getMoney();
  return (
    <IconCard href={href} icon={<Tile>{icon}</Tile>} title={name} sub={tag ?? `${money(done)} of ${money(total)} ${verb}`} amount={`${Math.min(100, Math.floor((done * 100) / total))}%`}>
      <span className="mt-1.5"><PixelBar blocks={progressBlocks(done, total)} label={`${name}: ${money(done)} of ${money(total)} ${verb}`} /></span>
    </IconCard>
  );
}
