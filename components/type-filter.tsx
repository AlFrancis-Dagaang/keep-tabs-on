"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** A dropdown of links, so the choice stays in the URL. `items` are built by the page (it knows the other params to keep). `prefix` goes before the current label on the button. */
export function TypeFilter({ items, label = "Filter by type", prefix, className }: { items: { label: string; href: string; current: boolean; icon?: ReactNode }[]; label?: string; prefix?: string; className?: string }) {
  const current = items.find((item) => item.current);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={label} className={cn("justify-between capitalize max-md:h-11", className)}>
          <span className="flex items-center gap-2">{current?.icon}{prefix}{current?.label}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {items.map((item) => (
          <DropdownMenuItem key={item.label} asChild className="capitalize">
            <Link href={item.href} aria-current={item.current ? "page" : undefined} className={cn("flex items-center gap-2", item.current && "font-medium")}>{item.icon}{item.label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
