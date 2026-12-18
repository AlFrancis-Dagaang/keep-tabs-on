"use client";

import { useActionState, useEffect, useState } from "react";
import { BeforeAccount } from "@/components/before-account";
import { useMoney } from "@/components/currency-provider";
import { FormSheetContent, useBackToClose } from "@/components/form-sheet";
import { type Paid, PaidScreen } from "@/components/finished-screen";
import { announceCompleted, PixelBar, useCompletedFlash } from "@/components/pixel-bar";
import { Banknote, Pencil, Plus, Trash2 } from "lucide-react";
import { PhotoField } from "@/components/photo-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Debt } from "@/db/schema";
import { directionLabels, progressBlocks, toInput } from "@/lib/money";
import { deleteDebt, type FormState, payDebt, saveDebt } from "./actions";

type Accounts = { id: string; name: string; balance: number }[];
type EditableDebt = Pick<Debt, "id" | "name" | "direction" | "total" | "deadline" | "paidBefore" | "setAsideBefore" | "setAsideBeforeAccountId" | "note">;

export function DebtProgress({ id, name, paid, total, direction }: { id: string; name: string; paid: number; total: number; direction: Debt["direction"] }) {
  const { money } = useMoney();
  const flashing = useCompletedFlash(id);
  return <PixelBar blocks={progressBlocks(paid, total)} flash={flashing} label={`${name}: ${money(paid)} of ${money(total)} ${direction === "owed" ? "received" : "paid"}`} />;
}

// locked: the debt has payments or receipts, so its direction can't change.
export function DebtForm({ accounts, today, debt, locked = false }: { accounts: { id: string; name: string }[]; today: string; debt?: EditableDebt; locked?: boolean }) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, setOpen);
  const title = debt ? "Edit debt" : "Add debt";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {debt ? <Button variant="ghost" size="sm"><Pencil />Edit</Button> : <Button size="sm"><Plus />Add debt</Button>}
      </DialogTrigger>
      <FormSheetContent title={title} description="Money you owe (a credit card, a loan) or money owed to you.">
        <DebtFields accounts={accounts} today={today} debt={debt} locked={locked} onSaved={() => setOpen(false)} />
      </FormSheetContent>
    </Dialog>
  );
}

// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function DebtFields({ accounts, today, debt, locked, onSaved }: { accounts: { id: string; name: string }[]; today: string; debt?: EditableDebt; locked: boolean; onSaved: () => void }) {
  const { symbol } = useMoney();
  const [state, action, pending] = useActionState(saveDebt, {});
  useEffect(() => {
    if (state.ok) onSaved();
  }, [state, onSaved]);

  const values = state.values;
  const [direction, setDirection] = useState<Debt["direction"]>((values?.direction as Debt["direction"]) || debt?.direction || "owe");
  const owed = direction === "owed";
  return (
    <form key={JSON.stringify(values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="id" value={debt?.id ?? ""} />
      {/* A disabled select isn't submitted, so a locked debt sends its direction through a hidden input. */}
      {locked && <input type="hidden" name="direction" value={direction} />}
      <Field label="Type" name="direction" state={state}>
        <Select name={locked ? undefined : "direction"} value={direction} onValueChange={(value) => setDirection(value as Debt["direction"])} disabled={locked}>
          <SelectTrigger id="direction" className="w-full" {...invalid(state, "direction")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="owe">{directionLabels.owe}</SelectItem>
            <SelectItem value="owed">{directionLabels.owed}</SelectItem>
          </SelectContent>
        </Select>
        {locked && <p className="text-sm text-muted-foreground">Has payments, so the type can&apos;t change.</p>}
      </Field>
      <Field label={owed ? "Who owes you" : "Who you owe"} name="name" state={state}>
        <Input id="name" name="name" placeholder={owed ? "Juan" : "Credit card"} defaultValue={values?.name ?? debt?.name} {...invalid(state, "name")} />
      </Field>
      <Field label={`Total ${owed ? "owed to you" : "owed"} (${symbol})`} name="total" state={state}>
        <Input id="total" name="total" inputMode="decimal" placeholder="0.00" className="tabular-nums"
          defaultValue={values?.total ?? (debt && toInput(debt.total))} {...invalid(state, "total")} />
      </Field>
      <Field label="Deadline" name="deadline" state={state}>
        <Input id="deadline" name="deadline" type="date" defaultValue={values?.deadline ?? debt?.deadline ?? today} {...invalid(state, "deadline")} />
      </Field>
      <Field label={`${owed ? "Received" : "Paid"} before tracking (${symbol})`} name="paidBefore" state={state}>
        <Input id="paidBefore" name="paidBefore" inputMode="decimal" placeholder="0.00" className="tabular-nums"
          defaultValue={values?.paidBefore ?? (debt?.paidBefore ? toInput(debt.paidBefore) : undefined)} {...invalid(state, "paidBefore")} />
      </Field>
      <BeforeAccount accounts={accounts} amount={values?.setAsideBefore ?? (debt?.setAsideBefore ? toInput(debt.setAsideBefore) : undefined)} accountId={values?.setAsideBeforeAccountId ?? debt?.setAsideBeforeAccountId}>
        <Field label={`Set aside before tracking (${symbol})`} name="setAsideBefore" state={state}>
          <Input id="setAsideBefore" name="setAsideBefore" inputMode="decimal" placeholder="0.00" className="tabular-nums"
            defaultValue={values?.setAsideBefore ?? (debt?.setAsideBefore ? toInput(debt.setAsideBefore) : undefined)} {...invalid(state, "setAsideBefore")} />
        </Field>
      </BeforeAccount>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={values?.note ?? debt?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : debt ? "Save debt" : "Add debt"}</Button>
      </DialogFooter>
    </form>
  );
}

export function PayDebt(props: { debt: { id: string; name: string; left: number; direction: Debt["direction"] }; accounts: Accounts; today: string }) {
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<Paid>(); // the finished screen replaces the form until the owner acts
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setDone(undefined);
  };
  useBackToClose(open, close);
  const owed = props.debt.direction === "owed";
  // Disabled rather than hidden once paid off: hiding it would unmount the form before it announces the flash.
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" disabled={props.debt.left === 0}><Banknote />{owed ? "Record receipt" : "Record payment"}</Button>
      </DialogTrigger>
      {done ? <PaidScreen paid={done} onClose={() => close(false)} /> : (
        <FormSheetContent title={owed ? "Record receipt" : "Record payment"} description={<>{props.debt.name}: {money(props.debt.left)} left to {owed ? "receive" : "pay"}. Partial {owed ? "repayments" : "payments"} are fine.</>}>
          <PayFields {...props} onSaved={setDone} />
        </FormSheetContent>
      )}
    </Dialog>
  );
}

function PayFields({ debt, accounts, today, onSaved }: { debt: { id: string; left: number; direction: Debt["direction"] }; accounts: Accounts; today: string; onSaved: (saved: Paid) => void }) {
  const { money, symbol } = useMoney();
  const [state, action, pending] = useActionState(payDebt, {});
  useEffect(() => {
    if (!state.ok || !state.saved) return;
    if (state.completed) announceCompleted(debt.id);
    onSaved(state.saved);
  }, [state, debt.id, onSaved]);

  const values = state.values;
  return (
    <form key={JSON.stringify(values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="debtId" value={debt.id} />
      <Field label={debt.direction === "owed" ? "To account" : "From account"} name="accountId" state={state}>
        <Select name="accountId" defaultValue={values?.accountId || undefined}>
          <SelectTrigger id="accountId" className="w-full" {...invalid(state, "accountId")}>
            <SelectValue placeholder="Pick an account" />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                {account.name} <span className="text-muted-foreground tabular-nums">{money(account.balance)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label={debt.direction === "owed" ? "From (optional)" : "To (optional)"} name="paidTo" state={state}>
        <Input id="paidTo" name="paidTo" placeholder="Landlord" defaultValue={values?.paidTo} {...invalid(state, "paidTo")} />
      </Field>
      <Field label={`Amount (${symbol})`} name="amount" state={state}>
        <Input id="amount" name="amount" inputMode="decimal" className="tabular-nums" defaultValue={values?.amount ?? toInput(debt.left)} {...invalid(state, "amount")} />
      </Field>
      <Field label="Date" name="date" state={state}>
        <Input id="date" name="date" type="date" defaultValue={values?.date ?? today} {...invalid(state, "date")} />
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={values?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <PhotoField />
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : debt.direction === "owed" ? "Record receipt" : "Record payment"}</Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteDebt({ id, name }: { id: string; name: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm"><Trash2 />Remove</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {name}?</DialogTitle>
          <DialogDescription>Its payments stay in Activity as expenses, and money received as income. This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        <form action={deleteDebt}>
          <input type="hidden" name="id" value={id} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive">Remove debt</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
