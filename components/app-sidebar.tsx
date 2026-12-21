"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { ArrowLeftRight, CalendarClock, CalendarRange, ChartNoAxesColumn, ChevronDown, HandCoins, Inbox, Landmark, LayoutDashboard, Newspaper, PiggyBank, Settings, Target, Vault } from "lucide-react";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

export const pages: { href: string; label: string; short?: string; group?: "plan"; icon: LucideIcon }[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/activity", label: "Activity", icon: ArrowLeftRight },
  { href: "/pending", label: "Pending", icon: Inbox },
  { href: "/bills", label: "Recurring bills", short: "Bills", icon: CalendarClock },
  { href: "/installments", group: "plan", label: "Installments", icon: CalendarRange },
  { href: "/goals", group: "plan", label: "Goals", icon: Target },
  { href: "/debts", group: "plan", label: "Debts", icon: HandCoins },
  { href: "/budget", group: "plan", label: "Budget", icon: PiggyBank },
  { href: "/insights", label: "Insights", icon: ChartNoAxesColumn },
  { href: "/wrapped", label: "Wrapped", icon: Newspaper },
  { href: "/set-aside", group: "plan", label: "Set aside", icon: Vault },
  { href: "/settings", label: "Settings", icon: Settings },
];

// The left sidebar, md and up; below that, MobileNav is a bottom tab bar.
export function AppSidebar() {
  return (
    <aside className="hidden border-r bg-surface px-3 py-6 md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col">
      <span className="px-3 pb-4 font-serif text-xl">Keep tabs on</span>
      <nav className="flex min-w-0 flex-1 flex-col gap-1">
        <NavLinks />
      </nav>
      <SignOutButton />
      <ThemeToggle />
    </aside>
  );
}

// usePathname suspends on routes with unknown params (/debts/[id]); the fallback is the same links, unlit
export function NavLinks() {
  return (
    <Suspense fallback={<Links pathname={null} />}>
      <CurrentLinks />
    </Suspense>
  );
}

function CurrentLinks() {
  return <Links pathname={usePathname()} />;
}

const linkClass = "flex w-full shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground";
const isCurrent = (pathname: string | null, href: string) => pathname === href || !!pathname?.startsWith(`${href}/`); // keeps Debts lit on /debts/[id]

function NavLink({ page: { href, label, icon: Icon }, pathname, indent }: { page: (typeof pages)[number]; pathname: string | null; indent?: boolean }) {
  const current = isCurrent(pathname, href);
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={cn(linkClass, indent && "pl-9", current && "bg-accent font-medium text-foreground")}>
      <Icon className="size-4" />
      {label}
    </Link>
  );
}

// Daily pages, one collapsible "Plan ahead" row (open by itself on its own pages), Insights; Settings sits at the bottom.
function Links({ pathname }: { pathname: string | null }) {
  const [asked, setAsked] = useState(false);
  const plan = pages.filter((page) => page.group === "plan");
  const open = asked || plan.some((page) => isCurrent(pathname, page.href));
  const daily = pages.filter((page) => !page.group && page.href !== "/insights" && page.href !== "/wrapped" && page.href !== "/settings");
  return (
    <>
      {daily.map((page) => <NavLink key={page.href} page={page} pathname={pathname} />)}
      <button type="button" aria-expanded={open} aria-controls="plan-ahead" onClick={() => setAsked(!open)} className={cn(linkClass, "justify-between")}>
        <span className="flex items-center gap-2"><CalendarRange className="size-4" />Plan ahead</span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div id="plan-ahead" className="flex flex-col gap-1">{plan.map((page) => <NavLink key={page.href} page={page} pathname={pathname} indent />)}</div>}
      <NavLink page={pages.find((page) => page.href === "/insights")!} pathname={pathname} />
      <NavLink page={pages.find((page) => page.href === "/wrapped")!} pathname={pathname} />
      <div className="flex-1" />
      <NavLink page={pages.find((page) => page.href === "/settings")!} pathname={pathname} />
    </>
  );
}
