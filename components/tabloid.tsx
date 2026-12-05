import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

// The newsprint paper turns dark with the app's dark mode (ink light, red kept); print is always black on white.
// Red (#c0392b) is for the EXTRA tag and the biggest bar only. On the dark paper it is a bar (needs 3:1, it has about 3.3:1); the tag carries white text (5.4:1).
const css = `
.tabloid{--paper:#f2eedf;--ink:#14130f;--red:#c0392b}
.dark .tabloid{--paper:#1c1b18;--ink:#ece8d8}
@media print{
  aside,nav,main>header,.fixed,.no-print{display:none!important}
  main{padding:0!important}
  .tabloid,.dark .tabloid{--paper:#fff;--ink:#000;padding:0!important}
  .tabloid .tag,.tabloid .hi{background:#000!important;color:#fff!important}
  .tabloid .box{break-inside:avoid}
}`;

const label = "font-sans text-[11px] font-semibold uppercase tracking-[0.1em]";

export function Tabloid({ children }: { children: React.ReactNode }) {
  return (
    <article className="tabloid bg-[var(--paper)] p-4 font-serif text-[var(--ink)] md:p-8">
      <style>{css}</style>
      {children}
    </article>
  );
}

/** Daily | Monthly as plain text tabs above the masthead, like a paper's sections. */
export function EditionTabs({ kind, dayHref, monthHref }: { kind: "day" | "month"; dayHref: string; monthHref: string }) {
  const tab = (on: boolean) => cn("flex min-h-11 items-center border-b-[3px] px-0.5 font-sans text-[13px] font-bold uppercase tracking-[0.12em]", on ? "border-[var(--ink)]" : "border-transparent opacity-55");
  return (
    <div className="no-print mb-1.5 flex justify-center gap-[18px]">
      <Link href={dayHref} aria-current={kind === "day" ? "page" : undefined} className={tab(kind === "day")}>Daily</Link>
      <Link href={monthHref} aria-current={kind === "month" ? "page" : undefined} className={tab(kind === "month")}>Monthly</Link>
    </div>
  );
}

/** The masthead and its dateline, with the previous/next arrows on it. A null link is an end of the range: the arrow stays, dimmed and not clickable. */
export function Masthead({ name, dateline, status, prev, next, noun }: { name: string; dateline: string; status: string | null; prev: string | null; next: string | null; noun: string }) {
  const arrow = (href: string | null, dir: "Previous" | "Next") => {
    const Icon = dir === "Previous" ? ChevronLeft : ChevronRight;
    const cls = "grid min-h-11 place-items-center print:invisible";
    return href
      ? <Link href={href} aria-label={`${dir} ${noun}`} className={cls}><Icon className="size-6" /></Link>
      : <span aria-hidden className={cn(cls, "opacity-35")}><Icon className="size-6" /></span>;
  };
  return (
    <>
      <div className="mb-1.5 border-y-[3px] border-t-[6px] border-[var(--ink)] py-2 text-center [border-top-style:double]">
        <h2 className="text-[clamp(30px,8vw,64px)] font-black uppercase leading-[0.95] tracking-tight">The Keep Tabs {name}</h2>
      </div>
      <div className="mb-3 grid grid-cols-[2.75rem_1fr_2.75rem] items-center border-b border-[var(--ink)]">
        {arrow(prev, "Previous")}
        <p className={cn(label, "text-center")}>
          {dateline}
          <small className="mt-0.5 block text-[10px] font-normal normal-case tracking-normal">
            {status ? <span className="inline-block border border-[var(--ink)] px-1.5 font-semibold uppercase tracking-[0.1em]">{status}</span> : <span className="opacity-70">Closed edition</span>}
          </small>
        </p>
        {arrow(next, "Next")}
      </div>
    </>
  );
}

export function Headline({ tag, headline, deck }: { tag: string; headline: string; deck: string }) {
  return (
    <>
      <span className="tag mb-1.5 inline-block bg-[var(--red)] px-2 py-0.5 font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-white">{tag}</span>
      <h3 className="mb-2 text-[clamp(30px,7vw,56px)] font-black uppercase leading-[0.98] tracking-tight">{headline}</h3>
      {deck && <p className="mb-3.5 border-l-4 border-[var(--ink)] pl-2.5 text-[17px] italic leading-snug">{deck}</p>}
    </>
  );
}

export function Stats({ items }: { items: [string, string][] }) {
  return (
    <div className="mb-3.5 grid grid-cols-3 border-2 border-[var(--ink)]">
      {items.map(([name, value]) => (
        <div key={name} className="min-w-0 border-r border-[var(--ink)] px-1.5 py-2 text-center last:border-r-0">
          <small className={cn(label, "block text-[10px]")}>{name}</small>
          <b className="text-[clamp(16px,4vw,28px)] font-black tabular-nums">{value}</b>
        </div>
      ))}
    </div>
  );
}

export function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3.5 md:grid-cols-[1.15fr_1fr]">{children}</div>;
}

export function Box({ title, wide, children }: { title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn("box border-t-[3px] border-[var(--ink)] pt-1.5", wide && "md:col-span-2")}>
      <h4 className={cn(label, "mb-2 text-xs font-bold tracking-[0.12em]")}>{title}</h4>
      {children}
    </section>
  );
}

export function Row({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 border-b border-dotted border-[var(--ink)]/50 py-1.5 text-[15px] last:border-b-0">
      <span className="min-w-0">{name}</span>
      <b className="shrink-0 tabular-nums">{value}</b>
    </div>
  );
}

/** Spend per day of the month as plain divs, like Insights' bars. Only the biggest day is red. */
export function DayBars({ perDay, biggest }: { perDay: number[]; biggest: number | null }) {
  const tallest = Math.max(1, ...perDay);
  return (
    <div className="flex h-16 items-end gap-0.5" aria-hidden>
      {perDay.map((amount, i) => (
        <i key={i} className={cn("min-w-0.5 flex-1 rounded-t-sm", i === biggest ? "hi bg-[var(--red)]" : "bg-[var(--ink)]")} style={{ height: `${Math.max(4, (amount / tallest) * 100)}%` }} />
      ))}
    </div>
  );
}

export function Pull({ quote }: { quote: string }) {
  return <p className="border-y-2 border-[var(--ink)] py-2.5 text-center text-2xl font-black italic leading-tight md:col-span-2">&ldquo;{quote}&rdquo;</p>;
}

export function Foot({ children }: { children: React.ReactNode }) {
  return <p className={cn(label, "mt-3.5 border-t-[3px] border-double border-[var(--ink)] pt-1.5 text-center text-[10px]")}>{children}</p>;
}

/** The empty edition: before the first entry. */
export function NothingPrinted() {
  return <p className="border-y-2 border-[var(--ink)] py-6 text-center text-2xl font-black italic">Nothing printed yet.</p>;
}
