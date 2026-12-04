"use client";

import { ChevronDown, X } from "lucide-react";
import { Fragment, useState } from "react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export type Choice = { value: string; label: string; detail?: string; icon?: React.ReactNode; group?: string }; // icon: a tile drawn before the label; group: a heading above its run of rows, so list rows of one group together

/**
 * A big button showing the chosen row that opens a bottom sheet of rows; choosing one closes it.
 * Phone forms use it instead of a dropdown. It sends nothing itself: the form holds the value in a hidden input.
 * `compact` stacks the caption over the choice, for two side by side.
 * A long list (over 8 rows) gets a search field; typing hides rows without a group, like "None".
 */
export function ChoiceSheet({ id, title, value, onChange, choices, placeholder, invalid, compact, empty }: {
  id?: string; title: string; value: string; onChange: (value: string) => void; choices: Choice[]; placeholder: string;
  invalid?: boolean; compact?: boolean; empty?: React.ReactNode; // shown instead of rows when there are none
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = choices.find((choice) => choice.value === value);
  const searchable = choices.length > 8; // shortcut: fixed threshold, make it a prop if another picker needs a different one
  const needle = query.trim().toLowerCase();
  const shown = needle ? choices.filter((choice) => choice.group && choice.label.toLowerCase().includes(needle)) : choices;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <SheetTrigger asChild>
        <button
          id={id}
          type="button"
          data-invalid={invalid}
          className={cn(
            "flex min-h-16 w-full items-center justify-between gap-2 rounded-xl border bg-surface px-3.5 py-2 text-left data-[invalid=true]:border-destructive",
            compact && "flex-col items-start justify-center gap-0"
          )}
        >
          {compact && <span className="text-xs text-muted-foreground">{title}</span>}
          {!compact && chosen?.icon}
          <span className="grid min-w-0 flex-1">
            <span className={cn("truncate font-semibold", !chosen && "font-normal text-muted-foreground")}>{chosen?.label ?? placeholder}</span>
            {(chosen?.detail ?? chosen?.group) && <span className="text-xs text-muted-foreground tabular-nums">{chosen?.detail ?? chosen?.group}</span>}
          </span>
          {!compact && <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        </button>
      </SheetTrigger>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[75dvh] gap-0 overflow-y-auto rounded-t-2xl md:mx-auto md:max-w-md bg-surface px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mb-2 flex items-center justify-between">
          <SheetTitle className="font-serif text-lg font-medium">{title}</SheetTitle>
          <SheetClose className="grid size-11 place-items-center rounded-full hover:bg-secondary" aria-label="Close"><X className="size-5" /></SheetClose>
        </div>
        {searchable && (
          <Input type="text" enterKeyHint="search" autoComplete="off" aria-label={`Search ${title}`} placeholder="Search…" value={query} onChange={(event) => setQuery(event.target.value)} className="mb-2 h-11" />
        )}
        {choices.length === 0 && empty}
        {needle && shown.length === 0 && <p className="py-3 text-sm text-muted-foreground">No match for “{query.trim()}”.</p>}
        {shown.map((choice, index) => (
          <Fragment key={choice.value}>
            {choice.group && choice.group !== shown[index - 1]?.group && <p className="pt-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{choice.group}</p>}
            <button
              type="button"
              aria-pressed={choice.value === value}
              onClick={() => {
                onChange(choice.value);
                setOpen(false);
                setQuery("");
              }}
              className="flex min-h-14 w-full items-center gap-3 border-b py-2 text-left last:border-0"
            >
              {choice.icon}
              <span className="grid flex-1">
                <span className="font-semibold">{choice.label}</span>
                {choice.detail && <span className="text-sm text-muted-foreground tabular-nums">{choice.detail}</span>}
              </span>
              {choice.value === value && <span className="font-bold text-primary" aria-hidden>✓</span>}
            </button>
          </Fragment>
        ))}
      </SheetContent>
    </Sheet>
  );
}
