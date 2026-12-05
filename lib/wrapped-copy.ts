import type { DayWrap, MonthWrap } from "@/lib/wrapped";

type Money = (centavos: number) => string;
export type Copy = { headline: string; deck: string; quote: string };

const times = (name: string, count: number, amount: number, money: Money) => `${name}, ${count} times. ${money(amount)}.`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Template copy for a day edition. Neutral: it states the numbers and never comments on them. */
export function dayCopy(wrap: DayWrap, money: Money): Copy {
  const { income, spent, top, categories, repeat } = wrap;
  const quote = repeat ? times(repeat.name, repeat.count, repeat.amount, money) : categories[0] ? `${categories[0].name} led the day.` : "Nothing stood out.";
  if (spent === 0) {
    return income === 0
      ? { headline: "A quiet day.", deck: "Nothing spent.", quote }
      : { headline: "Nothing spent.", deck: `${money(income)} came in and nothing went out.`, quote };
  }
  const headline = `Spent ${money(spent)}.${categories[0] ? ` ${categories[0].name} stole the show.` : ""}`;
  const flow = income === 0 ? `Nothing came in, ${money(spent)} went out.` : `${money(income)} came in, ${money(spent)} went out.`;
  const biggest = top ? ` The biggest single expense was ${top.name}, ${money(top.amount)}, ${Math.round((top.amount / spent) * 100)}% of the day.` : "";
  return { headline, deck: flow + biggest, quote };
}

/** Template copy for a month edition. `previousName` is only used when there is a change to compare. */
export function monthCopy(wrap: MonthWrap, money: Money, monthName: string, previousName: string): Copy {
  const { income, spent, left, change, biggestExpense, noSpendDays, categories, repeat } = wrap;
  const quote = repeat ? times(repeat.name, repeat.count, repeat.amount, money) : categories[0] ? `${categories[0].name} led the month.` : "Nothing stood out.";
  if (spent === 0) {
    return { headline: `${monthName}: nothing spent.`, deck: income > 0 ? `${money(income)} came in and nothing went out.` : "No spending recorded.", quote };
  }
  const outcome = income === 0 ? "" : left >= 0 ? `, ${money(left)} saved` : `, ${money(-left)} overspent`;
  const parts = [
    change === null ? "" : change === 0 ? `Spending held level with ${previousName}.` : `Spending ${change < 0 ? "fell" : "rose"} ${Math.abs(change)}% from ${previousName}.`,
    biggestExpense ? `${biggestExpense.name} was the biggest expense.` : "",
    noSpendDays > 0 ? `${plural(noSpendDays, "day")} cost nothing.` : "",
  ];
  return { headline: `${monthName}: ${money(spent)} gone${outcome}.`, deck: parts.filter(Boolean).join(" "), quote };
}

/** One sentence on the budget limits; null when no category has one. */
export function budgetCopy(budget: MonthWrap["budget"], money: Money): string | null {
  if (!budget) return null;
  const kept = budget.kept === budget.limited ? (budget.limited === 1 ? "Your limit was kept." : `All ${budget.limited} limits kept.`) : `${budget.kept} of ${plural(budget.limited, "limit")} kept.`;
  return budget.worst ? `${kept} ${budget.worst.name} went ${money(budget.worst.amount)} over its limit.` : kept;
}
