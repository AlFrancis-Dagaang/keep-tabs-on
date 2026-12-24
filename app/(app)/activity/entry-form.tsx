"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { ChoiceSheet } from "@/components/choice-sheet";
import { FormSheetContent, useBackToClose } from "@/components/form-sheet";
import { useMoney } from "@/components/currency-provider";
import { ArrowRight, ChevronLeft, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { FinishedScreen } from "@/components/finished-screen";
import { heroBlend } from "@/components/hero-block";
import { PhotoField } from "@/components/photo-field";
import { Tile } from "@/components/icon-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Category, Transaction } from "@/db/schema";
import { maxItems, parseMoney, setAsideOf, toInput } from "@/lib/money";
import { usePhone } from "@/lib/use-phone";
import { deleteEntry, editPayment, saveEntry, type FormState, type Saved } from "./actions";

type Options = {
  accounts: { id: string; name: string; balance: number }[];
  categories: Pick<Category, "id" | "name" | "kind" | "icon">[];
  today: string; // YYYY-MM-DD in Asia/Manila, from the server
  setAsideItems: { value: string; name: string; group: string }[]; // what a transfer can be set aside for: value is "kind:id"
};

type EditableEntry = Pick<Transaction, "id" | "type" | "amount" | "date" | "accountId" | "toAccountId" | "toName" | "categoryId" | "payee" | "note" | "setAsideBillId" | "setAsideDebtId" | "setAsideGoalId" | "setAsideInstallmentId" | "received"> & { photo?: string | null; items?: { name: string; amount: number }[] };

// Below 768px the dialog is a full-screen sheet with big touch targets (PhoneFields); from 768px up it is the dialog with selects (Fields).
const phoneSheet = "inset-0 top-0 left-0 flex h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none";

// A pending message being confirmed: it seeds a new entry's first values and rides along as the hidden pendingId. Amount is centavos.
export type Prefill = { pendingId: string; accountId: string; type: Transaction["type"]; amount: number; date: string; note?: string };

const prefillValues = (prefill: Prefill): NonNullable<FormState["values"]> => ({
  type: prefill.type, accountId: prefill.accountId, toAccountId: "", toName: "", fromName: "", categoryId: "",
  amount: toInput(prefill.amount), date: prefill.date, payee: "", note: prefill.note ?? "", setAside: "", paidTo: "", received: "",
});

/** "Add entry" with no entry; "Edit" with one. `floating` swaps the button for the round + that hovers over every phone page. With `prefill` it has no button: it opens on mount as "Confirm entry" and tells `onClose` when it closes. */
export function EntryForm({ entry, floating, prefill, onClose, ...options }: Options & { entry?: EditableEntry; floating?: boolean; prefill?: Prefill; onClose?: () => void }) {
  const [open, setOpen] = useState(!!prefill);
  const [done, setDone] = useState<(Saved & { notice?: string }) | undefined>(); // a new entry's finished screen replaces the form until the owner acts
  const [round, setRound] = useState(0); // "Add another" remounts the form clean
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setDone(undefined);
      onClose?.();
    }
  };
  useBackToClose(open, close);
  const phone = usePhone();
  const router = useRouter();
  // Closing a phone sheet runs history.back(), which would undo a push made at the same moment, so the push waits for it.
  const view = (href: string) => {
    if (phone) window.addEventListener("popstate", () => setTimeout(() => router.push(href)), { once: true });
    else router.push(href);
    close(false);
  };
  const title = entry ? "Edit entry" : prefill ? "Confirm entry" : "Add entry";
  const description = entry ? "Change this entry. The account balances follow." : prefill ? "From a pending message. Pick a category, then save." : "Money in, money out, or a move between your accounts.";
  return (
    <Dialog open={open} onOpenChange={close}>
      {!prefill && <DialogTrigger asChild>
        {floating ? (
          <Button size="icon" aria-label="Add entry" className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 size-14 rounded-full shadow-lg md:hidden">
            <Plus className="size-7" />
          </Button>
        ) : (
          <Button variant={entry ? "ghost" : "default"} size="sm">
            {entry ? <Pencil /> : <Plus />}
            {entry ? "Edit" : "Add entry"}
          </Button>
        )}
      </DialogTrigger>}
      {done ? (
        <DialogContent showCloseButton={false} className={phone ? phoneSheet : undefined} onOpenAutoFocus={(event) => event.preventDefault()}>
          <DialogTitle className="sr-only">Entry added</DialogTitle>
          <DialogDescription className="sr-only">Your new entry was saved.</DialogDescription>
          <FinishedScreen
            headline={done.headline}
            amount={done.amount}
            chip={done.chip}
            figures={[...done.balances.map((balance) => ({ label: `${balance.name} now`, value: balance.now })), ...(done.category ? [{ label: "Category", value: done.category }] : [])]}
            blocks={12}
            notice={done.notice}
            onDone={() => close(false)}
            onView={() => view(`/activity?from=${done.date}&to=${done.date}`)}
            onAnother={prefill ? undefined : () => { // a confirmed message can't be confirmed again
              setDone(undefined);
              setRound(round + 1);
            }}
            href={`/activity?from=${done.date}&to=${done.date}`}
          />
        </DialogContent>
      ) : phone ? (
        // The amount takes focus itself (autoFocus on an Add), so the dialog doesn't move it to the first button.
        <DialogContent showCloseButton={false} className={phoneSheet} onOpenAutoFocus={entry ? undefined : (event) => event.preventDefault()}>
          <DialogHeader className="flex-row items-center gap-2 px-2 pt-3 pb-1">
            <DialogClose asChild>
              <Button variant="ghost" size="icon" className="size-11 rounded-full" aria-label="Back"><ChevronLeft className="size-6" /></Button>
            </DialogClose>
            <DialogTitle className="font-serif text-lg font-medium">{title}</DialogTitle>
          </DialogHeader>
          <DialogDescription className="sr-only">{description}</DialogDescription>
          <PhoneFields key={round} {...options} entry={entry} prefill={prefill} onSaved={(saved, notice) => (saved ? setDone({ ...saved, notice }) : close(false))} />
        </DialogContent>
      ) : (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Fields key={round} {...options} entry={entry} prefill={prefill} onSaved={(saved, notice) => (saved ? setDone({ ...saved, notice }) : close(false))} />
        </DialogContent>
      )}
    </Dialog>
  );
}

// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function Fields({ accounts, categories, today, setAsideItems, entry, prefill, onSaved }: Options & { entry?: EditableEntry; prefill?: Prefill; onSaved: (saved?: Saved, notice?: string) => void }) {
  const { symbol } = useMoney();
  const [saved, action, pending] = useActionState(saveEntry, {});
  // Until a save fails, the form shows the entry being edited; after one, what was typed.
  const state: FormState = { ...saved, values: saved.values ?? (entry && {
    type: entry.type, accountId: entry.accountId, toAccountId: entry.toAccountId ?? "", toName: entry.toName ?? "", fromName: "", categoryId: entry.categoryId ?? "",
    amount: toInput(entry.amount), date: entry.date, payee: entry.payee ?? "", note: entry.note ?? "", setAside: linkOf(entry), paidTo: "", received: entry.received ? "1" : "",
  }) ?? (prefill && prefillValues(prefill)) };
  const [type, setType] = useState<Transaction["type"]>(entry?.type ?? prefill?.type ?? "expense");
  const [items, setItems] = useState<Item[] | null>(entry?.items?.length ? entry.items.map((item) => ({ name: item.name, amount: toInput(item.amount) })) : null); // null: not split
  const [received, setReceived] = useState(entry?.received ?? false);
  const [toOther, setToOther] = useState(!!entry?.toName); // a transfer to someone outside your accounts
  const [setAside, setSetAside] = useState((saved.values?.setAside ?? (entry && linkOf(entry))) || "");
  const [fromId, setFromId] = useState(() => state.values?.accountId || (entry ? "" : lastAccount(accounts)));
  const [fromOther, setFromOther] = useState(state.values?.accountId === OTHER); // money coming in from someone outside your accounts
  const pickFrom = (value: string) => {
    setFromOther(value === OTHER);
    setFromId(value === OTHER ? "" : value);
    if (value === OTHER) setToOther(false);
  };
  useEffect(() => {
    if (!saved.ok) return;
    if (saved.saved) {
      try {
        localStorage.setItem(LAST_ACCOUNT, saved.saved.accountId);
      } catch {}
    }
    if (saved.notice && !saved.saved) return; // an edit stays open so the notice can be read
    onSaved(saved.saved, saved.notice);
  }, [saved, onSaved]);

  const split = type === "expense" ? items : null;
  const kind = type === "income" ? "income" : "spending";
  const choices = categories.filter((category) => category.kind === kind);
  return (
    // Remounts after a failed save, so the selects show the refilled values once React resets the form.
    <form key={JSON.stringify(saved.values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      {entry && <input type="hidden" name="id" value={entry.id} />}
      {prefill && <input type="hidden" name="pendingId" value={prefill.pendingId} />}
      <Field label="Type" name="type" state={state}>
        <Select name="type" value={type} onValueChange={(value) => setType(value as Transaction["type"])}>
          <SelectTrigger id="type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="expense">Expense</SelectItem>
            <SelectItem value="income">Income</SelectItem>
            <SelectItem value="transfer">Transfer</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <AccountSelect label={type === "transfer" ? "From" : "Account"} name="accountId" accounts={accounts} state={state} value={fromOther && type === "transfer" ? OTHER : fromId} onChange={pickFrom} someoneElse={type === "transfer" && !entry} />
      {type === "transfer" && fromOther && (
        <Field label="Name" name="fromName" state={state}>
          <Input id="fromName" name="fromName" placeholder="Mom" defaultValue={state.values?.fromName} {...invalid(state, "fromName")} />
        </Field>
      )}
      {type === "transfer" ? (
        <>
          <AccountSelect key={String(fromOther)} label="To" name="toAccountId" accounts={accounts} state={state} other={fromOther ? undefined : { chosen: toOther, onChange: setToOther, name: state.values?.toName }} />
          {toOther && !fromOther && (
            <Field label="Name" name="toName" state={state}>
              <Input id="toName" name="toName" placeholder="Mom" defaultValue={state.values?.toName} {...invalid(state, "toName")} />
            </Field>
          )}
          {!fromOther && <SetAsideField state={state} items={setAsideItems} value={setAside} onChange={setSetAside} />}
        </>
      ) : (
        <>
        <Field label="Category" name="categoryId" state={state}>
          <Select key={kind} name="categoryId" defaultValue={choices.some((category) => category.id === state.values?.categoryId) ? state.values?.categoryId : undefined}>
            <SelectTrigger id="categoryId" className="w-full" aria-invalid={!!state.errors?.categoryId}>
              <SelectValue placeholder={choices.length ? "Pick a category" : "No categories yet"} />
            </SelectTrigger>
            <SelectContent>
              {choices.map((category) => (
                <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {choices.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Add {kind} categories in <Link href="/settings" className="underline">Settings</Link>.
            </p>
          )}
        </Field>
        <WhatField type={type} state={state} />
        {type === "income" && <ReceivedField checked={received} onChange={setReceived} />}
        </>
      )}
      <Field label={`Amount (${symbol})`} name="amount" state={state}>
        <Input key={split ? "sum" : "own"} id="amount" name="amount" inputMode="decimal" placeholder="0.00" className="tabular-nums" readOnly={!!split} {...(split ? { value: toInput(splitSum(split)) } : { defaultValue: state.values?.amount })} {...invalid(state, "amount")} />
      </Field>
      {type === "expense" && <ItemsField items={items} onChange={setItems} />}
      <Field label="Date" name="date" state={state}>
        <Input id="date" name="date" type="date" defaultValue={state.values?.date ?? today} {...invalid(state, "date")} />
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={state.values?.note} {...invalid(state, "note")} />
      </Field>
      <PhotoField current={entry?.photo ? { id: entry.id, version: entry.photo.slice(-10) } : null} />
      {saved.notice && <p role="status" className="text-sm text-muted-foreground">{saved.notice}</p>}
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : entry ? "Save changes" : "Add entry"}</Button>
      </DialogFooter>
    </form>
  );
}

type Item = { name: string; amount: string };

const splitSum = (items: Item[]) => items.reduce((sum, item) => sum + (parseMoney(item.amount) ?? 0), 0);

// An expense made of named parts (the groceries): the amount becomes their sum. Posted as parallel itemName / itemAmount lists.
function ItemsField({ items, onChange, big }: { items: Item[] | null; onChange: (items: Item[] | null) => void; big?: boolean }) {
  const blank = { name: "", amount: "" };
  if (!items) return <Button type="button" variant="secondary" className={big ? "h-12" : undefined} onClick={() => onChange([blank, blank])}>Split into items</Button>;
  const set = (i: number, patch: Partial<Item>) => onChange(items.map((item, j) => (j === i ? { ...item, ...patch } : item)));
  return (
    <div className="grid gap-2">
      <Label>Items</Label>
      {items.map((item, i) => (
        <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2">
          <Input name="itemName" aria-label={`Item ${i + 1} name`} placeholder="Rice" maxLength={60} className={big ? "h-12" : undefined} value={item.name} onChange={(event) => set(i, { name: event.target.value })} />
          <Input name="itemAmount" inputMode="decimal" aria-label={`Item ${i + 1} amount`} placeholder="0.00" className={`tabular-nums ${big ? "h-12" : ""}`} value={item.amount} onChange={(event) => set(i, { amount: event.target.value })} />
          <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Remove item ${i + 1}`} disabled={items.length <= 2} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex justify-between">
        <Button type="button" variant="secondary" className={big ? "h-11" : undefined} disabled={items.length >= maxItems} onClick={() => onChange([...items, blank])}>
          <Plus />
          Add item
        </Button>
        <Button type="button" variant="ghost" className={big ? "h-11" : undefined} onClick={() => onChange(null)}>Don&apos;t split</Button>
      </div>
    </div>
  );
}

// The payee column, worded for what people type: what they bought, or who paid them. Transfers have neither.
function WhatField({ type, state, className }: { type: Transaction["type"]; state: FormState; className?: string }) {
  return (
    <Field label={type === "income" ? "From (optional)" : "What (optional)"} name="payee" state={state}>
      <Input id="payee" name="payee" placeholder={type === "income" ? "Employer" : "Coffee"} className={className} defaultValue={state.values?.payee} {...invalid(state, "payee")} />
    </Field>
  );
}

// Money from someone else (a friend paying you back) is recorded as income but kept out of income totals.
function ReceivedField({ checked, onChange, big }: { checked: boolean; onChange: (checked: boolean) => void; big?: boolean }) {
  return (
    <label className={`flex items-center gap-2 text-sm ${big ? "min-h-11" : ""}`}>
      <input type="checkbox" name="received" value="1" className="size-4 accent-primary" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      Received from someone (not income)
    </label>
  );
}

function SetAsideField({ state, items, value, onChange }: { state: FormState; items: Options["setAsideItems"]; value: string; onChange: (value: string) => void }) {
  const choices = [{ value: "", label: "None" }, ...items.map((item) => ({ value: item.value, label: item.name, group: item.group }))];
  return (
    <Field label="For (optional)" name="setAside" state={state}>
      {/* The sheet only holds the choice, so the form gets it from this hidden input ("" is None). */}
      <input type="hidden" name="setAside" value={value} />
      <ChoiceSheet id="setAside" title="For" value={value} onChange={onChange} choices={choices} placeholder="None" invalid={!!state.errors?.setAside} />
      <p className="text-sm text-muted-foreground">Counts toward its Set aside bar. Nothing is paid.</p>
    </Field>
  );
}

const LAST_ACCOUNT = "lastAccountId";

// The account the last new entry used, if it is still one of yours. localStorage can be blocked, so a miss is just "none".
function lastAccount(accounts: Options["accounts"]) {
  try {
    const id = localStorage.getItem(LAST_ACCOUNT);
    return accounts.find((account) => account.id === id)?.id ?? "";
  } catch {
    return "";
  }
}

// The phone form: same fields and the same saveEntry as Fields, but the choices are big buttons that open bottom sheets.
// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function PhoneFields({ accounts, categories, today, setAsideItems, entry, prefill, onSaved }: Options & { entry?: EditableEntry; prefill?: Prefill; onSaved: (saved?: Saved, notice?: string) => void }) {
  const { symbol, money } = useMoney();
  const [saved, action, pending] = useActionState(saveEntry, {});
  const state: FormState = { ...saved, values: saved.values ?? (entry && {
    type: entry.type, accountId: entry.accountId, toAccountId: entry.toAccountId ?? "", toName: entry.toName ?? "", fromName: "", categoryId: entry.categoryId ?? "",
    amount: toInput(entry.amount), date: entry.date, payee: entry.payee ?? "", note: entry.note ?? "", setAside: linkOf(entry), paidTo: "", received: entry.received ? "1" : "",
  }) ?? (prefill && prefillValues(prefill)) };
  const [type, setType] = useState<Transaction["type"]>(entry?.type ?? prefill?.type ?? "expense");
  const [accountId, setAccountId] = useState(() => entry?.accountId ?? prefill?.accountId ?? lastAccount(accounts));
  const [to, setTo] = useState(entry?.toName ? OTHER : entry?.toAccountId ?? ""); // an account id, OTHER for a name, or none yet
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? "");
  const [items, setItems] = useState<Item[] | null>(entry?.items?.length ? entry.items.map((item) => ({ name: item.name, amount: toInput(item.amount) })) : null); // null: not split
  const [setAside, setSetAside] = useState(entry ? linkOf(entry) : "");
  const [received, setReceived] = useState(entry?.received ?? false);
  const [fromOther, setFromOther] = useState(state.values?.accountId === OTHER); // money coming in from someone outside your accounts
  const pickFrom = (value: string) => {
    setFromOther(value === OTHER);
    if (value !== OTHER) return setAccountId(value);
    if (to === OTHER) setTo("");
  };
  const [amountLength, setAmountLength] = useState(state.values?.amount?.length ?? 0);
  useEffect(() => {
    if (!saved.ok) return;
    if (!entry) {
      try {
        localStorage.setItem(LAST_ACCOUNT, accountId);
      } catch {}
    }
    if (saved.notice && !saved.saved) return; // an edit stays open so the notice can be read
    onSaved(saved.saved, saved.notice);
  }, [saved, onSaved, entry, accountId]);

  const split = type === "expense" ? items : null;
  const kind = type === "income" ? "income" : "spending";
  const transfer = type === "transfer";
  const shownLength = split ? toInput(splitSum(split)).length : amountLength;
  const amountSize = shownLength <= 8 ? "text-6xl" : shownLength <= 11 ? "text-5xl" : "text-4xl"; // so 18,900.00 and more still fit
  const accountChoices = accounts.map((account) => ({ value: account.id, label: account.name, detail: money(account.balance), icon: <Tile><Wallet className="size-5" /></Tile> }));
  return (
    <form key={JSON.stringify(saved.values ?? {})} action={action} className="flex min-h-0 flex-1 flex-col">
      {entry && <input type="hidden" name="id" value={entry.id} />}
      {prefill && <input type="hidden" name="pendingId" value={prefill.pendingId} />}
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="accountId" value={transfer && fromOther ? OTHER : accountId} />
      <input type="hidden" name="toAccountId" value={to === OTHER ? "" : to} />
      <input type="hidden" name="categoryId" value={categoryId} />
      <div style={heroBlend} className="grid shrink-0 gap-3 rounded-b-[28px] bg-primary px-4 pt-2 pb-5 text-primary-foreground">
        <div className="grid grid-cols-3 rounded-xl bg-white/20 p-1">
          {(["expense", "income", "transfer"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={type === option}
              onClick={() => {
                setType(option);
                setCategoryId("");
              }}
              className="min-h-11 rounded-lg text-sm font-medium capitalize aria-pressed:bg-surface aria-pressed:text-foreground aria-pressed:shadow-xs"
            >
              {option}
            </button>
          ))}
        </div>
        <div className="grid gap-1">
          <div className="flex items-baseline justify-center gap-1.5 pt-4">
            <span className="font-serif text-3xl opacity-85">{symbol}</span>
            <Input
              id="amount"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              aria-label={`Amount (${symbol})`}
              autoFocus={!entry}
              className={`h-auto w-full min-w-0 border-0 bg-transparent p-0 text-center font-serif shadow-none tabular-nums focus-visible:ring-0 dark:bg-transparent placeholder:text-primary-foreground/60 ${amountSize}`}
              key={split ? "sum" : "own"}
              readOnly={!!split}
              {...(split ? { value: toInput(splitSum(split)) } : { defaultValue: state.values?.amount })}
              onChange={(event) => setAmountLength(event.target.value.length)}
              {...invalid(state, "amount")}
            />
          </div>
          {state.errors?.amount && <p id="amount-error" className="text-center text-sm">{state.errors.amount}</p>}
        </div>
      </div>
      <div className="grid flex-1 grid-cols-1 content-start gap-4 overflow-y-auto px-4 py-4">
        {type === "expense" && <ItemsField items={items} onChange={setItems} big />}
        {transfer ? (
          <div className="grid gap-2">
            <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-1">
              <ChoiceSheet id="accountId" title="From" compact value={fromOther ? OTHER : accountId} onChange={pickFrom} choices={entry ? accountChoices : [...accountChoices, { value: OTHER, label: "Someone else…", detail: "Saved as received" }]} placeholder="Pick…" invalid={!!state.errors?.accountId} />
              <ArrowRight className="size-4 self-center text-muted-foreground" aria-hidden />
              <ChoiceSheet
                id="toAccountId"
                title="To"
                compact
                value={to}
                onChange={setTo}
                choices={fromOther ? accountChoices : [...accountChoices, { value: OTHER, label: "Someone else…", detail: "Not one of your accounts" }]}
                placeholder="Pick…"
                invalid={!!state.errors?.toAccountId}
              />
            </div>
            {(["accountId", "toAccountId"] as const).map((name) => state.errors?.[name] && <p key={name} id={`${name}-error`} className="text-sm text-destructive">{state.errors[name]}</p>)}
          </div>
        ) : (
          <Field label="Account" name="accountId" state={state}>
            <ChoiceSheet id="accountId" title="Account" value={accountId} onChange={setAccountId} choices={accountChoices} placeholder="Pick an account" invalid={!!state.errors?.accountId} />
          </Field>
        )}
        {transfer && fromOther && (
          <Field label="Name" name="fromName" state={state}>
            <Input id="fromName" name="fromName" placeholder="Mom" className="h-12" defaultValue={state.values?.fromName} {...invalid(state, "fromName")} />
          </Field>
        )}
        {transfer && !fromOther && to === OTHER && (
          <Field label="Name" name="toName" state={state}>
            <Input id="toName" name="toName" placeholder="Mom" className="h-12" defaultValue={state.values?.toName} {...invalid(state, "toName")} />
          </Field>
        )}
        {transfer && !fromOther && <SetAsideField state={state} items={setAsideItems} value={setAside} onChange={setSetAside} />}
        {!transfer && (
          <Field label="Category" name="categoryId" state={state}>
            <ChoiceSheet
              id="categoryId"
              title="Category"
              value={categoryId}
              onChange={setCategoryId}
              choices={categories.filter((category) => category.kind === kind).map((category) => ({ value: category.id, label: category.name, icon: <CategoryIcon icon={category.icon} size={42} /> }))}
              placeholder="Pick a category"
              invalid={!!state.errors?.categoryId}
              empty={
                <p className="py-3 text-sm text-muted-foreground">
                  No categories yet. Add {kind} categories in <Link href="/settings" className="underline">Settings</Link>.
                </p>
              }
            />
          </Field>
        )}
        {!transfer && <WhatField type={type} state={state} className="h-12" />}
        {type === "income" && <ReceivedField checked={received} onChange={setReceived} big />}
        <div className="grid gap-2">
          <Input id="date" name="date" type="date" aria-label="Date" className="h-12" defaultValue={state.values?.date ?? today} {...invalid(state, "date")} />
          {state.errors?.date && <p id="date-error" className="text-sm text-destructive">{state.errors.date}</p>}
          <Input id="note" name="note" aria-label="Note (optional)" placeholder="Add a note" className="h-12" defaultValue={state.values?.note} {...invalid(state, "note")} />
          {state.errors?.note && <p id="note-error" className="text-sm text-destructive">{state.errors.note}</p>}
          <PhotoField current={entry?.photo ? { id: entry.id, version: entry.photo.slice(-10) } : null} />
          {saved.notice && <p role="status" className="text-sm text-muted-foreground">{saved.notice}</p>}
        </div>
      </div>
      <div className="border-t bg-background px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button type="submit" size="lg" className="h-14 w-full rounded-xl text-base font-semibold" disabled={pending}>{pending ? "Saving…" : entry ? "Save changes" : "Add entry"}</Button>
      </div>
    </form>
  );
}

type FieldName = keyof NonNullable<FormState["errors"]>;

function invalid(state: FormState, name: FieldName) {
  return { "aria-invalid": !!state.errors?.[name], "aria-describedby": state.errors?.[name] ? `${name}-error` : undefined };
}

function Field({ label, name, state, children }: { label: string; name: FieldName; state: FormState; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2">
      <Label htmlFor={name}>{label}</Label>
      {children}
      {state.errors?.[name] && <p id={`${name}-error`} className="text-sm text-destructive">{state.errors[name]}</p>}
    </div>
  );
}

const OTHER = "other";

function linkOf(entry: Parameters<typeof setAsideOf>[0]) {
  const link = setAsideOf(entry);
  return link ? `${link.kind}:${link.id}` : "";
}

// With `other`, the list ends in "Someone else…", which swaps the account for a free-text name (the select then sends nothing).
// With `value`, the parent holds the choice; `someoneElse` adds a "Someone else…" row that only reports itself to onChange (as OTHER).
function AccountSelect({ label, name, accounts, state, other, value, onChange, someoneElse }: {
  label: string; name: "accountId" | "toAccountId"; accounts: Options["accounts"]; state: FormState; value?: string; onChange?: (value: string) => void; someoneElse?: boolean;
  other?: { chosen: boolean; onChange: (chosen: boolean) => void; name?: string };
}) {
  const { money } = useMoney();
  return (
    <Field label={label} name={name} state={state}>
      <Select
        name={other?.chosen ? undefined : name}
        value={value}
        defaultValue={(other?.chosen ? OTHER : state.values?.[name]) || undefined}
        onValueChange={(next) => {
          onChange?.(next);
          other?.onChange(next === OTHER);
        }}
      >
        <SelectTrigger id={name} className="w-full" {...invalid(state, name)}>
          <SelectValue placeholder="Pick an account" />
        </SelectTrigger>
        <SelectContent>
          {accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
              {account.name} <span className="text-muted-foreground tabular-nums">{money(account.balance)}</span>
            </SelectItem>
          ))}
          {other && <SelectItem value={OTHER}>Someone else…</SelectItem>}
          {someoneElse && <SelectItem value={OTHER}>Someone else… <span className="text-muted-foreground">saved as received</span></SelectItem>}
        </SelectContent>
      </Select>
    </Field>
  );
}

// paidTo is left out for goals: Add money goes into the goal's own account, so there is no one to name.
type PaymentToEdit = { id: string; amount: number; date: string; accountId: string; note: string | null; paidTo?: string | null; photo?: string | null };

/** Edit on a bill, installment, debt or goal payment: amount, date, account and note. `amountLocked` shows the amount but can't change it. */
export function EditPayment({ payment, accounts, accountLabel = "Paid from", paidToLabel = "To (optional)", amountLocked = false }: {
  payment: PaymentToEdit; accounts: Options["accounts"]; accountLabel?: string; paidToLabel?: string; amountLocked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, setOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Pencil />
          Edit
        </Button>
      </DialogTrigger>
      <FormSheetContent title="Edit payment" description="Change this payment. The account balances and progress follow.">
        <PaymentFields payment={payment} accounts={accounts} accountLabel={accountLabel} paidToLabel={paidToLabel} amountLocked={amountLocked} onSaved={() => setOpen(false)} />
      </FormSheetContent>
    </Dialog>
  );
}

function PaymentFields({ payment, accounts, accountLabel, paidToLabel, amountLocked, onSaved }: {
  payment: PaymentToEdit; accounts: Options["accounts"]; accountLabel: string; paidToLabel: string; amountLocked: boolean; onSaved: () => void;
}) {
  const { symbol } = useMoney();
  const [saved, action, pending] = useActionState(editPayment, {});
  const state: FormState = { ...saved, values: saved.values ?? {
    type: "", accountId: payment.accountId, toAccountId: "", toName: "", fromName: "", categoryId: "", amount: toInput(payment.amount), date: payment.date, payee: "", note: payment.note ?? "", setAside: "", paidTo: payment.paidTo ?? "", received: "",
  } };
  useEffect(() => {
    if (saved.ok && !saved.notice) onSaved(); // with a notice the dialog stays open so it can be read
  }, [saved, onSaved]);

  return (
    <form key={JSON.stringify(saved.values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="id" value={payment.id} />
      <Field label={`Amount (${symbol})`} name="amount" state={state}>
        {/* readOnly, not disabled, so the amount is still sent */}
        <Input id="amount" name="amount" inputMode="decimal" className="tabular-nums" defaultValue={state.values?.amount} readOnly={amountLocked} {...invalid(state, "amount")} />
        {amountLocked && <p className="text-sm text-muted-foreground">Locked: this payment is in a finished cycle. Remove it and record it again to change the amount.</p>}
      </Field>
      <Field label="Date" name="date" state={state}>
        <Input id="date" name="date" type="date" defaultValue={state.values?.date} {...invalid(state, "date")} />
      </Field>
      <AccountSelect label={accountLabel} name="accountId" accounts={accounts} state={state} />
      {payment.paidTo !== undefined && (
        <Field label={paidToLabel} name="paidTo" state={state}>
          <Input id="paidTo" name="paidTo" placeholder="Landlord" defaultValue={state.values?.paidTo} {...invalid(state, "paidTo")} />
        </Field>
      )}
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={state.values?.note} {...invalid(state, "note")} />
      </Field>
      <PhotoField current={payment.photo ? { id: payment.id, version: payment.photo.slice(-10) } : null} />
      {saved.notice && <p role="status" className="text-sm text-muted-foreground">{saved.notice}</p>}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="secondary">Cancel</Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </DialogFooter>
    </form>
  );
}

/** `what` and `consequence` word the confirm for a payment ("Remove this payment?", what changes) instead of an entry. */
export function DeleteEntry({ id, label, what = "entry", consequence, after }: { id: string; label: string; what?: string; consequence?: string; after?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Trash2 />
          Remove
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove this {what}?</DialogTitle>
          <DialogDescription>{label}. {consequence ?? "The account balances change back."} This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        <form
          action={async (formData) => {
            const result = await deleteEntry(formData);
            if (result.error) setError(result.error);
            else {
              setOpen(false);
              if (after) router.push(after);
            }
          }}
        >
          <input type="hidden" name="id" value={id} />
          {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive">
              Remove {what}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
