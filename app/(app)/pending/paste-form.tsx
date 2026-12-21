"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type FormState, pasteMessage } from "./actions";

export function PasteForm({ accounts }: { accounts: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(pasteMessage, {});
  const { values, errors } = state;
  return (
    <form key={JSON.stringify(values ?? {})} action={action} className="grid max-w-2xl grid-cols-1 gap-4 rounded-xl border bg-surface p-4">
      <h2 className="font-serif text-xl">Paste a message</h2>
      <div className="grid grid-cols-1 gap-2">
        <Label htmlFor="accountId">Account</Label>
        <Select name="accountId" defaultValue={values?.accountId || undefined}>
          <SelectTrigger id="accountId" className="w-full" {...invalid(state, "accountId")}>
            <SelectValue placeholder="Pick an account" />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors?.accountId && <p id="accountId-error" className="text-sm text-destructive">{errors.accountId}</p>}
      </div>
      <div className="grid grid-cols-1 gap-2">
        <Label htmlFor="text">Message</Label>
        <textarea
          id="text"
          name="text"
          rows={6}
          placeholder="Paste the bank email text here"
          defaultValue={values?.text}
          className="w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
          {...invalid(state, "text")}
        />
        {errors?.text && <p id="text-error" className="text-sm text-destructive">{errors.text}</p>}
      </div>
      {errors?.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      {state.ok && <p role="status" className="text-sm text-muted-foreground">Added to pending.{state.notice ? ` ${state.notice}` : ""}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full md:w-auto md:self-start">
        {pending ? "Reading…" : "Add to pending"}
      </Button>
    </form>
  );
}

function invalid(state: FormState, name: "accountId" | "text") {
  return { "aria-invalid": !!state.errors?.[name], "aria-describedby": state.errors?.[name] ? `${name}-error` : undefined };
}
