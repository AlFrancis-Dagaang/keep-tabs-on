"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Currency, currencies, currencySymbol } from "@/lib/money";
import { saveCurrency } from "./actions";

/** The Currency picker: Save says "Saving…" while it works, then "Saved" until the choice is changed again. */
export function CurrencyForm({ currency }: { currency: Currency }) {
  const [state, action, pending] = useActionState(saveCurrency, { ok: false });
  const [changed, setChanged] = useState(false);
  return (
    <form action={action} onSubmit={() => setChanged(false)} className="flex items-center gap-3">
      <select name="currency" aria-label="Currency" defaultValue={currency} onChange={() => setChanged(true)} className="h-9 rounded-md border bg-transparent px-3 text-sm">
        {currencies.map((code) => <option key={code} value={code}>{code} ({currencySymbol(code)})</option>)}
      </select>
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      <span role="status" className="text-sm text-muted-foreground">{state.ok && !pending && !changed && "Saved"}</span>
    </form>
  );
}
