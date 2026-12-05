import Link from "next/link";
import { cn } from "cn";

const cell = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border bg-surface px-3 text-sm tabular-nums";

/** Prev, numbered pages (first, last and the current one's neighbours past 7) and Next as links; nothing when there is one page. */
export function Pager({ page, pages, total, per, href }: { page: number; pages: number; total: number; per: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const shown = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => pages <= 7 || n === 1 || n === pages || Math.abs(n - page) <= 1);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span className="text-sm text-muted-foreground tabular-nums">{(page - 1) * per + 1}–{Math.min(page * per, total)} of {total}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        {page > 1 ? <Link href={href(page - 1)} className={cell}>Prev</Link> : <span className={cn(cell, "opacity-40")} aria-disabled>Prev</span>}
        {shown.map((n, i) => (
          <span key={n} className="contents">
            {i > 0 && n - shown[i - 1] > 1 && <span className="text-muted-foreground">…</span>}
            <Link href={href(n)} aria-current={n === page ? "page" : undefined} className={cn(cell, n === page && "border-foreground bg-foreground text-background")}>{n}</Link>
          </span>
        ))}
        {page < pages ? <Link href={href(page + 1)} className={cell}>Next</Link> : <span className={cn(cell, "opacity-40")} aria-disabled>Next</span>}
      </span>
    </nav>
  );
}
