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
const arrow = "grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--ink)] text-[var(--paper)]";

export function Tabloid({ children }: { children: React.ReactNode }) {
  return (
    <article className="tabloid bg-[var(--paper)] p-4 font-serif text-[var(--ink)] md:p-8">
      <style>{css}</style>
      {children}
    </article>
  );
}

/** Day | Month switch and the previous/next arrows. A null link is an end of the range: the arrow stays, dimmed and not clickable. */
export function EditionNav({ kind, dayHref, monthHref, title, status, prev, next, noun }: {
  kind: "day" | "month"; dayHref: string; monthHref: string; title: string; status: string | null; prev: string | null; next: string | null; noun: string;
}) {
  const tab = (on: boolean) => cn("grid min-h-11 place-items-center font-sans text-sm font-semibold", on ? "bg-[var(--ink)] text-[var(--paper)]" : "opacity-70");
  return (
    <div className="no-print mb-3">
      <div className="mb-2.5 grid grid-cols-2 overflow-hidden rounded-xl border-2 border-[var(--ink)]">
        <Link href={dayHref} aria-current={kind === "day" ? "page" : undefined} className={tab(kind === "day")}>Day</Link>
        <Link href={monthHref} aria-current={kind === "month" ? "page" : undefined} className={tab(kind === "month")}>Month</Link>
      </div>
      <div className="flex items-center gap-1">
        {prev ? <Link href={prev} aria-label={`Previous ${noun}`} className={arrow}><ChevronLeft className="size-5" /></Link> : <span aria-hidden className={cn(arrow, "opacity-40")}><ChevronLeft className="size-5" /></span>}
        <p className="flex-1 text-center font-sans text-[15px] font-semibold">
          {title}
          <small className="block text-xs font-normal opacity-70">{status ?? "Closed edition"}</small>
        </p>
        {next ? <Link href={next} aria-label={`Next ${noun}`} className={arrow}><ChevronRight className="size-5" /></Link> : <span aria-hidden className={cn(arrow, "opacity-40")}><ChevronRight className="size-5" /></span>}
      </div>
    </div>
  );
}

export function Masthead({ name, dateline, status }: { name: string; dateline: string; status: string | null }) {
  return (
    <>
      <div className="mb-1.5 border-y-[3px] border-t-[6px] border-[var(--ink)] py-2 text-center [border-top-style:double]">
        <h2 className="text-[clamp(30px,8vw,64px)] font-black uppercase leading-[0.95] tracking-tight">The Keep Tabs {name}</h2>
      </div>
      <div className={cn(label, "mb-3 flex justify-between gap-2 border-b border-[var(--ink)] py-1.5")}>
        <span>{dateline}</span>
        {status && <span className="border border-[var(--ink)] px-1.5">{status}</span>}
        <span>Price: free</span>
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
