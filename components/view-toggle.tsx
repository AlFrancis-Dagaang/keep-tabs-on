import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

/** A two-choice switch of links on a light track: the current half is a raised card, the other is muted text. Each half is at least 44px tall. */
export function ViewToggle({ items, className }: { items: { label: string; href: string; current: boolean; icon?: ReactNode }[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1", className)}>
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.current ? "page" : undefined}
          className={cn("flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm [&_svg]:size-4", item.current ? "bg-surface font-semibold shadow-sm ring-1 ring-border" : "font-medium text-muted-foreground hover:text-foreground")}
        >
          {item.icon}
          {item.label}
        </Link>
      ))}
    </div>
  );
}
