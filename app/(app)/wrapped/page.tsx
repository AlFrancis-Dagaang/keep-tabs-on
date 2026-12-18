import { and, asc, eq, gte, lte, min } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { LoadingBar } from "@/components/loading-bar";
import { PageHeader } from "@/components/page-header";
import { Box, DayBars, EditionTabs, Foot, Grid, Headline, Masthead, NothingPrinted, Pull, Row, Stats, Tabloid } from "@/components/tabloid";
import { accounts, budgetMonths, categories, transactions } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { manilaMonth, monthRange, outsideNetWorth, previousMonth } from "@/lib/money";
import { getMoney } from "@/lib/settings";
import { budgetCopy, dayCopy, monthCopy } from "@/lib/wrapped-copy";
import { dayWrap } from "@/lib/wrapped-day";
import { monthWrap } from "@/lib/wrapped-month";

type Search = Promise<{ day?: string; month?: string }>;

export default function WrappedPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <PageHeader title="Wrapped" description="Your day and your month, front page." />
      <Suspense fallback={<LoadingBar />}>
        <Wrapped searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const fullDate = new Intl.DateTimeFormat("en-PH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-PH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (month: string) => new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month));
const longMonth = (month: string) => new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" }).format(new Date(month));
// Dates stay "YYYY-MM-DD" strings and compare as strings, so the server's zone never shifts a day.
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isDate = (value: string | undefined): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && addDays(value, 0) === value;
const foot = "All figures from your own entries · transfers between your accounts left out";

async function Wrapped({ searchParams }: { searchParams: Search }) {
  const money = await getMoney();
  const userId = await getUserId();
  const search = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const thisMonth = manilaMonth(new Date());
  // Anything that is not a real past or current month or day falls back to today's edition.
  const askedMonth = `${search.month}-01`;
  const month = isDate(askedMonth) && askedMonth <= thisMonth ? askedMonth : null;
  const day = isDate(search.day) && search.day <= today ? search.day : today;

  const range = month ? { from: previousMonth(month), to: monthRange(month).to } : { from: day, to: day };
  // shortcut: loads the month and the one before into JS, switch to SQL sums when a month passes a few thousand rows.
  const { entries, userCategories, limits, earliest, outside } = await withUser(userId, async (tx) => ({
    entries: await tx.select({
      type: transactions.type, amount: transactions.amount, date: transactions.date, categoryId: transactions.categoryId,
      billId: transactions.billId, debtId: transactions.debtId, installmentId: transactions.installmentId, payee: transactions.payee,
      received: transactions.received, accountId: transactions.accountId, toAccountId: transactions.toAccountId, toName: transactions.toName,
      setAsideBillId: transactions.setAsideBillId, setAsideDebtId: transactions.setAsideDebtId, setAsideGoalId: transactions.setAsideGoalId, setAsideInstallmentId: transactions.setAsideInstallmentId,
    }).from(transactions).where(and(
      eq(transactions.userId, userId),
      gte(transactions.date, range.from), lte(transactions.date, range.to),
    )),
    userCategories: await tx.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name)),
    limits: month ? await tx.select({ categoryId: budgetMonths.categoryId, month: budgetMonths.month, budget: budgetMonths.budget }).from(budgetMonths).where(and(eq(budgetMonths.userId, userId), lte(budgetMonths.month, month))) : [],
    outside: outsideNetWorth(await tx.select({ id: accounts.id, includeInNetWorth: accounts.includeInNetWorth }).from(accounts).where(eq(accounts.userId, userId))),
    earliest: (await tx.select({ date: min(transactions.date) }).from(transactions).where(eq(transactions.userId, userId)))[0].date,
  }));

  const links = { dayHref: "/wrapped", monthHref: `/wrapped?month=${(month ?? day).slice(0, 7)}` };

  if (month) {
    const before = previousMonth(month);
    const first = earliest && `${earliest.slice(0, 7)}-01`;
    const status = month === thisMonth ? "Month so far" : null;
    const title = monthName(month);
    const wrap = monthWrap(month, entries, userCategories, limits, today, outside);
    const copy = monthCopy(wrap, money, longMonth(month), longMonth(before));
    const budget = budgetCopy(wrap.budget, money);
    return (
      <Tabloid>
        <EditionTabs kind="month" {...links} />
        <Masthead
          name="Monthly" dateline={title} status={status} noun="month"
          prev={first && month > first ? `/wrapped?month=${before.slice(0, 7)}` : null}
          next={month < thisMonth ? `/wrapped?month=${addDays(monthRange(month).to, 1).slice(0, 7)}` : null}
        />
        {!first || month < first ? <NothingPrinted /> : (
          <>
            <Headline tag="Special edition · the month in money" headline={copy.headline} deck={copy.deck} />
            <Stats items={[["Income", money(wrap.income)], ["Spent", money(wrap.spent)], ["Left", money(wrap.left)]]} />
            <Grid>
              <Box title="Spending, day by day" wide>
                <DayBars perDay={wrap.perDay} biggest={wrap.biggestDay ? Number(wrap.biggestDay.date.slice(8)) - 1 : null} />
                <p className="mt-2 text-[15px] leading-snug">
                  {wrap.biggestDay ? `Biggest day: ${shortDate.format(new Date(wrap.biggestDay.date))}, ${money(wrap.biggestDay.amount)}. ` : "No spending this month. "}
                  {wrap.biggestExpense && `Biggest single expense: ${wrap.biggestExpense.name}, ${money(wrap.biggestExpense.amount)}.`}
                </p>
              </Box>
              <Box title="Where it went">
                {wrap.categories.slice(0, 3).map((row) => <Row key={row.name} name={row.name} value={money(row.amount)} />)}
                {wrap.categories.length === 0 && <p className="text-[15px]">Nothing spent.</p>}
                <Link href={`/insights?month=${month.slice(0, 7)}`} className="no-print mt-2 inline-flex min-h-11 items-center font-sans text-sm font-semibold underline underline-offset-2">Full breakdown in Insights</Link>
              </Box>
              <Box title="The numbers">
                <Row name="Daily average" value={money(wrap.average)} />
                <Row name="No-spend days" value={`${wrap.noSpendDays} of ${wrap.days}`} />
                {wrap.repeat && <Row name="Most repeated" value={`${wrap.repeat.name} ×${wrap.repeat.count}`} />}
                {wrap.change !== null && <Row name={`vs ${longMonth(before)}`} value={`${wrap.change > 0 ? "+" : ""}${wrap.change}%`} />}
              </Box>
              {budget && <Box title="Budget verdict" wide><p className="text-[15px] leading-snug">{budget}</p></Box>}
              <Pull quote={copy.quote} />
            </Grid>
          </>
        )}
        <Foot>{foot}</Foot>
      </Tabloid>
    );
  }

  const wrap = dayWrap(day, entries, userCategories, outside);
  const copy = dayCopy(wrap, money);
  const status = day === today ? "Today so far" : null;
  const title = fullDate.format(new Date(day));
  return (
    <Tabloid>
      <EditionTabs kind="day" {...links} />
      <Masthead
        name="Daily" dateline={title} status={status} noun="day"
        prev={earliest && day > earliest ? `/wrapped?day=${addDays(day, -1)}` : null}
        next={day < today ? `/wrapped?day=${addDays(day, 1)}` : null}
      />
      {!earliest || day < earliest ? <NothingPrinted /> : (
        <>
          <Headline tag="Extra · the day in money" headline={copy.headline} deck={copy.deck} />
          <Stats items={[["In", money(wrap.income)], ["Out", money(wrap.spent)], ["Entries", String(wrap.entries)]]} />
          <Grid>
            {wrap.top && <Box title="Biggest single expense"><Row name={wrap.top.name} value={money(wrap.top.amount)} /></Box>}
            {wrap.categories.length > 0 && <Box title="Where it went">{wrap.categories.map((row) => <Row key={row.name} name={row.name} value={money(row.amount)} />)}</Box>}
            {wrap.payments.length > 0 && (
              <Box title="Bills, debts and installments paid" wide>
                {wrap.payments.map((p) => <Row key={p.kind} name={`${p.kind} payments${p.count > 1 ? ` ×${p.count}` : ""}`} value={money(p.amount)} />)}
              </Box>
            )}
            <Pull quote={copy.quote} />
          </Grid>
        </>
      )}
      <Foot>{foot}</Foot>
    </Tabloid>
  );
}
