"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Wraps a form's "before tracking" amount field and, once that amount is above 0, asks which account the money sits in. */
export function BeforeAccount({ accounts, amount, accountId, children }: {
  accounts: { id: string; name: string }[];
  amount: string | undefined;
  accountId: string | null | undefined;
  children: React.ReactNode;
}) {
  const [filled, setFilled] = useState(Number(amount?.replaceAll(",", "")) > 0);
  return (
    <div
      className="grid grid-cols-1 gap-4"
      onInput={(e) => {
        const input = e.target as HTMLInputElement;
        if (input.name === "setAsideBefore") setFilled(Number(input.value.replaceAll(",", "")) > 0);
      }}
    >
      {children}
      {filled && (
        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="setAsideBeforeAccountId">Account holding it</Label>
          <Select name="setAsideBeforeAccountId" defaultValue={accountId ?? "none"}>
            <SelectTrigger id="setAsideBeforeAccountId" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not assigned</SelectItem>
              {accounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
