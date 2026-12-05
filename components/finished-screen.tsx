"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { heroBlend } from "@/components/hero-block";
import { PixelBar } from "@/components/pixel-bar";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { usePhone } from "@/lib/use-phone";

/** The moment after a save (docs/design.md): clay hero with a check, what changed, figures and one strong Done. Fills the Add entry sheet on a phone and sits in its dialog on desktop. */
export function FinishedScreen({ headline, amount, chip, figures, blocks, win = false, notice, onDone, onAnother, onView, href, view = "View in Activity" }: {
  headline: string; amount: string; chip: string;
  figures: { label: string; value: string; sub?: string }[]; // the first one carries the blocks
  blocks: number; // 12 on the entry screen as a flourish, real progress on payment screens
  notice?: string; // something that did not save with it, shown under the headline
  win?: boolean; // a finished bill cycle or debt: the first card turns green
  onDone: () => void; onAnother?: () => void; onView: () => void; href: string; view?: string; // the link: Activity after an entry, the item's page after a payment
}) {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col gap-4">
      <div style={heroBlend} className="rounded-xl px-5 pt-6 pb-6 text-center text-primary-foreground max-md:rounded-t-none max-md:rounded-b-[28px] max-md:pt-14">
        <span className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-white/20 motion-safe:animate-drop"><Check className="size-8" aria-hidden /></span>
        <div className="text-sm opacity-90">{headline}</div>
        <div className="my-1 font-serif text-[46px] leading-[1.05] font-medium tabular-nums">{amount}</div>
        <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-[13px]">{chip}</span>
      </div>
      {notice && <p className="text-center text-sm text-muted-foreground max-md:px-4">{notice}</p>}
      <div className="grid content-start gap-2.5 max-md:flex-1 max-md:px-4 md:grid-cols-2">
        {figures.map((figure, i) => (
          <div key={figure.label} className={`grid gap-1 rounded-2xl border bg-surface px-4 py-3.5 ${win && i === 0 ? "border-[#0F7A47] dark:border-[#4CC38A]" : ""}`}>
            <small className="text-[13px] text-muted-foreground">{figure.label}</small>
            <b className={`font-serif text-2xl font-medium tabular-nums ${win && i === 0 ? "text-[#0F7A47] dark:text-[#4CC38A]" : ""}`}>{figure.value}</b>
            {figure.sub && <div className="text-sm text-muted-foreground">{figure.sub}</div>}
            {i === 0 && <div className="mt-2.5"><PixelBar blocks={blocks} label="Done" /></div>}
          </div>
        ))}
      </div>
      {/* Phone: stacked and pinned like the Add entry Save button, Done first. Desktop: a row, reversed so Done ends up at the right. */}
      <div className="grid gap-2 max-md:border-t max-md:bg-background max-md:px-4 max-md:pt-3 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] md:flex md:flex-row-reverse">
        <Button size="lg" className="h-14 rounded-xl text-base font-semibold md:h-9 md:rounded-md md:text-sm" onClick={onDone}>Done</Button>
        {onAnother && <Button variant="secondary" className="h-12 rounded-xl md:h-9 md:rounded-md" onClick={onAnother}>Add another</Button>}
        <Button asChild variant="ghost" className="h-11 md:h-9">
          <Link href={href} onClick={(event) => {
          event.preventDefault();
          onView();
        }}>{view}</Link>
        </Button>
      </div>
    </div>
  );
}

/** What a pay action returns: strings already formatted, plus the item's page. `sub` is the line under the figure; `blocks` is its real progress. */
export type Paid = { headline: string; amount: string; chip: string; figures: { label: string; value: string; sub?: string }[]; blocks: number; win: boolean; href: string; view: string };

// Same full-screen sheet on a phone as the Add entry finished screen.
const phoneSheet = "inset-0 top-0 left-0 flex h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:max-w-none";

/** The dialog content a Record payment form swaps in once the payment is saved. `onClose` closes the dialog. */
export function PaidScreen({ paid, onClose }: { paid: Paid; onClose: () => void }) {
  const phone = usePhone();
  const router = useRouter();
  return (
    <DialogContent showCloseButton={false} className={phone ? phoneSheet : undefined} onOpenAutoFocus={(event) => event.preventDefault()}>
      <DialogTitle className="sr-only">Payment recorded</DialogTitle>
      <DialogDescription className="sr-only">Your payment was saved.</DialogDescription>
      <FinishedScreen
        {...paid}
        onDone={onClose}
        // Closing a phone sheet runs history.back(), which would undo a push made at the same moment, so the push waits for it.
        onView={() => {
          if (phone) window.addEventListener("popstate", () => setTimeout(() => router.push(paid.href)), { once: true });
          else router.push(paid.href);
          onClose();
        }}
      />
    </DialogContent>
  );
}
