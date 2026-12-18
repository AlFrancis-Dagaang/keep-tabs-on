"use client";

import { useActionState, useEffect, useState } from "react";
import { FormSheetContent, useBackToClose } from "@/components/form-sheet";
import { BeforeAccount } from "@/components/before-account";
import { useMoney } from "@/components/currency-provider";
import { type Paid, PaidScreen } from "@/components/finished-screen";
import { Banknote, Pencil, Plus, Trash2 } from "lucide-react";
import { PhotoField } from "@/components/photo-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Installment } from "@/db/schema";
import { toInput } from "@/lib/money";
import { deleteInstallment, type FormState, payInstallment, saveInstallment } from "./actions";

type Accounts = { id: string; name: string; balance: number }[];
type EditableInstallment = Pick<Installment, "id" | "name" | "monthlyAmount" | "months" | "paidBefore" | "setAsideBefore" | "setAsideBeforeAccountId" | "nextDueDate" | "note">;

export function InstallmentForm({ accounts, today, installment }: { accounts: { id: string; name: string }[]; today: string; installment?: EditableInstallment }) {
  const [open, setOpen] = useState(false);
  useBackToClose(open, setOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {installment ? <Button variant="ghost" size="sm"><Pencil />Edit</Button> : <Button size="sm"><Plus />Add installment</Button>}
      </DialogTrigger>
      <FormSheetContent title={installment ? "Edit installment" : "Add installment"} description="A purchase paid in equal monthly payments. You can change the due date anytime.">
        <Fields accounts={accounts} today={today} installment={installment} onSaved={() => setOpen(false)} />
      </FormSheetContent>
    </Dialog>
  );
}

// Lives inside DialogContent, which unmounts on close, so each open starts with a clean form.
function Fields({ accounts, today, installment, onSaved }: { accounts: { id: string; name: string }[]; today: string; installment?: EditableInstallment; onSaved: () => void }) {
  const { money, symbol } = useMoney();
  const [state, action, pending] = useActionState(saveInstallment, {});
  useEffect(() => {
    if (state.ok) onSaved();
  }, [state, onSaved]);

  const values = state.values;
  return (
    <form key={JSON.stringify(values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="id" value={installment?.id ?? ""} />
      <Field label="Name" name="name" state={state}>
        <Input id="name" name="name" placeholder="Phone" defaultValue={values?.name ?? installment?.name} {...invalid(state, "name")} />
      </Field>
      <Field label={`Monthly amount (${symbol})`} name="monthlyAmount" state={state}>
        <Input id="monthlyAmount" name="monthlyAmount" inputMode="decimal" placeholder="0.00" className="tabular-nums"
          defaultValue={values?.monthlyAmount ?? (installment && toInput(installment.monthlyAmount))} {...invalid(state, "monthlyAmount")} />
      </Field>
      <Field label="Months" name="months" state={state}>
        <Input id="months" name="months" inputMode="numeric" placeholder="12" className="tabular-nums"
          defaultValue={values?.months ?? installment?.months} {...invalid(state, "months")} />
        {installment && <p className="text-sm text-muted-foreground">Total {money(installment.monthlyAmount * installment.months)}</p>}
      </Field>
      <Field label="Months paid before tracking" name="paidBefore" state={state}>
        <Input id="paidBefore" name="paidBefore" inputMode="numeric" placeholder="0" className="tabular-nums"
          defaultValue={values?.paidBefore ?? (installment?.paidBefore ? installment.paidBefore : undefined)} {...invalid(state, "paidBefore")} />
      </Field>
      <BeforeAccount accounts={accounts} amount={values?.setAsideBefore ?? (installment?.setAsideBefore ? toInput(installment.setAsideBefore) : undefined)} accountId={values?.setAsideBeforeAccountId ?? installment?.setAsideBeforeAccountId}>
        <Field label={`Set aside before tracking (${symbol})`} name="setAsideBefore" state={state}>
          <Input id="setAsideBefore" name="setAsideBefore" inputMode="decimal" placeholder="0.00" className="tabular-nums"
            defaultValue={values?.setAsideBefore ?? (installment?.setAsideBefore ? toInput(installment.setAsideBefore) : undefined)} {...invalid(state, "setAsideBefore")} />
        </Field>
      </BeforeAccount>
      <Field label="Next due date" name="nextDueDate" state={state}>
        <Input id="nextDueDate" name="nextDueDate" type="date" defaultValue={values?.nextDueDate ?? installment?.nextDueDate ?? today} {...invalid(state, "nextDueDate")} />
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={values?.note ?? installment?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : installment ? "Save installment" : "Add installment"}</Button>
      </DialogFooter>
    </form>
  );
}

// `finished` disables the button instead of hiding it, so the last payment's finished screen isn't unmounted by the refresh.
export function PayInstallment({ finished, ...props }: { installment: { id: string; name: string; monthlyAmount: number }; accounts: Accounts; today: string; finished?: boolean }) {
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
        <Button variant="secondary" size="sm" disabled={finished && !done}><Banknote />Record payment</Button>
      </DialogTrigger>
      {done ? <PaidScreen paid={done} onClose={() => close(false)} /> : (
        <FormSheetContent title="Record payment" description={<>{props.installment.name}: {money(props.installment.monthlyAmount)} a month.</>}>
          <PayFields {...props} onSaved={setDone} />
        </FormSheetContent>
      )}
    </Dialog>
  );
}

function PayFields({ installment, accounts, today, onSaved }: { installment: { id: string }; accounts: Accounts; today: string; onSaved: (saved: Paid) => void }) {
  const { money } = useMoney();
  const [state, action, pending] = useActionState(payInstallment, {});
  useEffect(() => {
    if (state.ok && state.saved) onSaved(state.saved);
  }, [state, onSaved]);

  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="grid grid-cols-1 gap-4">
      <input type="hidden" name="installmentId" value={installment.id} />
      <Field label="From account" name="accountId" state={state}>
        <Select name="accountId" defaultValue={state.values?.accountId || undefined}>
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
      <Field label="Date" name="date" state={state}>
        <Input id="date" name="date" type="date" defaultValue={state.values?.date ?? today} {...invalid(state, "date")} />
      </Field>
      <Field label="To (optional)" name="paidTo" state={state}>
        <Input id="paidTo" name="paidTo" list="paid-to-accounts" placeholder="Landlord" defaultValue={state.values?.paidTo} {...invalid(state, "paidTo")} />
        <datalist id="paid-to-accounts">{accounts.map((account) => <option key={account.id} value={account.name} />)}</datalist>
      </Field>
      <Field label="Note (optional)" name="note" state={state}>
        <Input id="note" name="note" defaultValue={state.values?.note ?? undefined} {...invalid(state, "note")} />
      </Field>
      <PhotoField />
      {state.errors?.installmentId && <p role="alert" className="text-sm text-destructive">{state.errors.installmentId}</p>}
      <DialogFooter>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Record payment"}</Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteInstallment({ id, name }: { id: string; name: string }) {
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
        <form action={deleteInstallment}>
          <input type="hidden" name="id" value={id} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive">Remove installment</Button>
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
