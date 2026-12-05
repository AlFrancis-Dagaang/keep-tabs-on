import Link from "next/link";
import { cn } from "cn";

/** A two-choice switch of links, like the Wrapped tabs' ink border: the current one is filled. Each half is at least 44px tall. */
export function ViewToggle({ items, className }: { items: { label: string; href: string; current: boolean }[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 overflow-hidden rounded-xl border-2 border-foreground", className)}>
      {items.map((item) => (
        <Link key={item.label} href={item.href} aria-current={item.current ? "page" : undefined} className={cn("grid min-h-11 place-items-center text-sm font-semibold", item.current ? "bg-foreground text-background" : "opacity-70")}>
          {item.label}
        </Link>
      ))}
    </div>
  );
}
