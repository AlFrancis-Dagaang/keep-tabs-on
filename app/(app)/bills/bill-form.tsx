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
import type { Bill } from "@/db/schema";
import { progressBlocks, repeatLabels, toInput } from "@/lib/money";
import { deleteBill, type FormState, payBill, saveBill } from "./actions";

type Accounts = { id: string; name: string; balance: number }[];
type EditableBill = Pick<Bill, "id" | "name" | "amount" | "setAsideBefore" | "setAsideBeforeAccountId" | "nextDueDate" | "repeat" | "note">;

export function BillProgress({ id, name, paid, amount }: { id: string; name: string; paid: number; amount: number }) {
  const { money } = useMoney();
  const flashing = useCompletedFlash(id);
  // While flashing, show the cycle that just closed; after that, the new cycle's bar.
  return flashing
    ? <PixelBar blocks={12} flash label={`${name}: paid in full`} />
    : <PixelBar key="cycle" blocks={progressBlocks(paid, amount)} label={`${name}: ${money(paid)} of ${money(amount)} paid this cycle`} />;
}

export function BillForm({ accounts, today, bill }: { accounts: { id: string; name: string }[]; today: string; bill?: EditableBill }) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, setOpen);
  const title = bill ? "Edit bill" : "Add bill";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {bill ? <Button variant="ghost" size="sm"><Pencil />Edit</Button> : <Button size="sm"><Plus />Add bill</Button>}
      </DialogTrigger>
      <FormSheetContent title={title} description="A bill that repeats. You can change the due date anytime.">
        <BillFields accounts={accounts} today={today} bill={bill} onSaved={() => setOpen(false)} />
      </FormSheetContent>
    </Dialog>
  );
}

// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function BillFields({ accounts, today, bill, onSaved }: { accounts: { id: string; name: string }[]; today: string; bill?: EditableBill; onSaved: () => void }) {
  const { symbol } = useMoney();
  const [state, action, pending] = useActionState(saveBill, {});
  useEffect(() => {
    if (state.ok) onSaved();
  }, [state, onSaved]);

  const values = state.values;
  return (
    // Remounts after a failed save, so the select shows the refilled value once React resets the form.
    <form key={JSON.stringify(values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="id" value={bill?.id ?? ""} />
      <Field label="Name" name="name" state={state}>
        <Input id="name" name="name" placeholder="Internet" defaultValue={values?.name ?? bill?.name} {...invalid(state, "name")} />
      </Field>
      <Field label={`Amount (${symbol})`} name="amount" state={state}>
        <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" className="tabular-nums"
          defaultValue={values?.amount ?? (bill && toInput(bill.amount))} {...invalid(state, "amount")} />
      </Field>
      <BeforeAccount accounts={accounts} amount={values?.setAsideBefore ?? (bill?.setAsideBefore ? toInput(bill.setAsideBefore) : undefined)} accountId={values?.setAsideBeforeAccountId ?? bill?.setAsideBeforeAccountId}>
        <Field label={`Set aside before tracking (${symbol})`} name="setAsideBefore" state={state}>
          <Input id="setAsideBefore" name="setAsideBefore" inputMode="decimal" placeholder="0.00" className="tabular-nums"
            defaultValue={values?.setAsideBefore ?? (bill?.setAsideBefore ? toInput(bill.setAsideBefore) : undefined)} {...invalid(state, "setAsideBefore")} />
        </Field>
      </BeforeAccount>
      <Field label="Next due date" name="nextDueDate" state={state}>
        <Input id="nextDueDate" name="nextDueDate" type="date" defaultValue={values?.nextDueDate ?? bill?.nextDueDate ?? today} {...invalid(state, "nextDueDate")} />
      </Field>
      <Field label="Repeats" name="repeat" state={state}>
        <Select name="repeat" defaultValue={values?.repeat || bill?.repeat || "monthly"}>
          <SelectTrigger id="repeat" className="w-full" {...invalid(state, "repeat")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(repeatLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={values?.note ?? bill?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : bill ? "Save bill" : "Add bill"}</Button>
      </DialogFooter>
    </form>
  );
}

export function PayBill(props: { bill: { id: string; name: string; left: number }; accounts: Accounts; today: string }) {
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<Paid>(); // the finished screen replaces the form until the owner acts
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setDone(undefined);
  };
  useBackToClose(open, close);
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm"><Banknote />Record payment</Button>
      </DialogTrigger>
      {done ? <PaidScreen paid={done} onClose={() => close(false)} /> : (
        <FormSheetContent title="Record payment" description={<>{props.bill.name}: {money(props.bill.left)} left this cycle. Partial payments are fine.</>}>
          <PayFields {...props} onSaved={setDone} />
        </FormSheetContent>
      )}
    </Dialog>
  );
}

function PayFields({ bill, accounts, today, onSaved }: { bill: { id: string; left: number }; accounts: Accounts; today: string; onSaved: (saved: Paid) => void }) {
  const { money, symbol } = useMoney();
  const [state, action, pending] = useActionState(payBill, {});
  useEffect(() => {
    if (!state.ok || !state.saved) return;
    if (state.completed) announceCompleted(bill.id);
    onSaved(state.saved);
  }, [state, bill.id, onSaved]);

  const values = state.values;
  return (
    <form key={JSON.stringify(values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="billId" value={bill.id} />
      <Field label="From account" name="accountId" state={state}>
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
      <Field label="To (optional)" name="paidTo" state={state}>
        <Input id="paidTo" name="paidTo" placeholder="Landlord" defaultValue={values?.paidTo} {...invalid(state, "paidTo")} />
      </Field>
      <Field label={`Amount (${symbol})`} name="amount" state={state}>
        <Input id="amount" name="amount" inputMode="decimal" className="tabular-nums" defaultValue={values?.amount ?? toInput(bill.left)} {...invalid(state, "amount")} />
      </Field>
      <Field label="Date" name="date" state={state}>
        <Input id="date" name="date" type="date" defaultValue={values?.date ?? today} {...invalid(state, "date")} />
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={values?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <PhotoField />
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Record payment"}</Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteBill({ id, name }: { id: string; name: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm"><Trash2 />Remove</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {name}?</DialogTitle>
          <DialogDescription>Its payments stay in Activity as expenses. This can&apos;t be undone.</DialogDescription>
        </DialogHeader>
        <form action={deleteBill}>
          <input type="hidden" name="id" value={id} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive">Remove bill</Button>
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
