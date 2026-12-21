"use client";

import { useState, useTransition } from "react";
import { useMoney } from "@/components/currency-provider";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/money";
import { EntryForm, type Prefill } from "../activity/entry-form";
import { skipPending } from "./actions";

type Options = Omit<Parameters<typeof EntryForm>[0], "entry" | "floating" | "prefill" | "onClose">;
type Row = {
  id: string; accountId: string; account: string; date: string; amount: number; direction: "in" | "out"; reference: string | null; text: string;
  lookAlike?: { label: string; date: string };
};

// One EntryForm for the whole list: saving refreshes the page and drops the row, which must not take the finished screen with it.
export function PendingList({ rows, options }: { rows: Row[]; options: Options }) {
  const { money } = useMoney();
  const [confirming, setConfirming] = useState<Prefill>();
  const [skipping, startSkip] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const skip = (id: string) =>
    startSkip(async () => {
      const result = await skipPending(id);
      setErrors((current) => ({ ...current, [id]: "error" in result ? result.error : "" }));
    });
  const confirm = (row: Row) => setConfirming({ pendingId: row.id, accountId: row.accountId, type: row.direction === "in" ? "income" : "expense", amount: row.amount, date: row.date });
  // The list can empty while the finished screen is still open, so the form below must outlive it.
  if (rows.length === 0 && !confirming) return <p className="rounded-xl border bg-surface p-6 text-muted-foreground">Nothing pending. Paste a bank message above to add one.</p>;
  return (
    <div className="rounded-xl border bg-surface max-md:border-0 max-md:bg-transparent">
      {rows.length > 0 && <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Date</TableHead>
            <TableHead>Account</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>Message</TableHead>
            <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="pl-4 align-top">{formatDate(row.date)}</TableCell>
              <TableCell data-label="Account" className="align-top">{row.account}</TableCell>
              <TableCell data-card="end" className="text-right font-medium whitespace-nowrap tabular-nums align-top">{row.direction === "in" ? "+" : "−"}{money(row.amount)}</TableCell>
              <TableCell data-label="Reference" className="align-top break-all">{row.reference ?? "None"}</TableCell>
              <TableCell data-label="Message" className="max-w-md align-top text-sm whitespace-pre-wrap text-muted-foreground">{row.text}</TableCell>
              <TableCell data-card="actions" className="pr-4 align-top md:text-right">
                {row.lookAlike && <p className="mb-2 text-sm text-primary">Looks like {row.lookAlike.label} on {formatDate(row.lookAlike.date)}</p>}
                <div className="flex flex-wrap gap-2 md:justify-end">
                  {row.lookAlike ? (
                    <>
                      <Button variant="ghost" size="sm" disabled={skipping} onClick={() => skip(row.id)}>Same, skip</Button>
                      <Button size="sm" onClick={() => confirm(row)}>Import anyway</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" onClick={() => confirm(row)}>Confirm</Button>
                      <Button variant="ghost" size="sm" disabled={skipping} onClick={() => skip(row.id)}>Skip</Button>
                    </>
                  )}
                </div>
                {errors[row.id] && <p role="alert" className="mt-2 text-sm text-destructive">{errors[row.id]}</p>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>}
      {confirming && <EntryForm key={confirming.pendingId} {...options} prefill={confirming} onClose={() => setConfirming(undefined)} />}
    </div>
  );
}
