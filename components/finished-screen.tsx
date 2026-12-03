import Link from "next/link";
import { Check } from "lucide-react";
import { heroBlend } from "@/components/hero-block";
import { PixelBar } from "@/components/pixel-bar";
import { Button } from "@/components/ui/button";

/** The moment after a save (docs/design.md): clay hero with a check, what changed, figures and one strong Done. Fills the Add entry sheet on a phone and sits in its dialog on desktop. */
export function FinishedScreen({ headline, amount, chip, figures, blocks, onDone, onAnother, onView, href }: {
  headline: string; amount: string; chip: string;
  figures: { label: string; value: string }[]; // the first one carries the blocks
  blocks: number; // 12 on the entry screen as a flourish, real progress on payment screens
  onDone: () => void; onAnother: () => void; onView: () => void; href: string; // "View in Activity"
}) {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col gap-4">
      <div style={heroBlend} className="rounded-xl px-5 pt-6 pb-6 text-center text-primary-foreground max-md:rounded-t-none max-md:rounded-b-[28px] max-md:pt-14">
        <span className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-white/20 motion-safe:animate-drop"><Check className="size-8" aria-hidden /></span>
        <div className="text-sm opacity-90">{headline}</div>
        <div className="my-1 font-serif text-[46px] leading-[1.05] font-medium tabular-nums">{amount}</div>
        <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-[13px]">{chip}</span>
      </div>
      <div className="grid content-start gap-2.5 max-md:flex-1 max-md:px-4 md:grid-cols-2">
        {figures.map((figure, i) => (
          <div key={figure.label} className="grid gap-1 rounded-2xl border bg-surface px-4 py-3.5">
            <small className="text-[13px] text-muted-foreground">{figure.label}</small>
            <b className="font-serif text-2xl font-medium tabular-nums">{figure.value}</b>
            {i === 0 && <div className="mt-2.5"><PixelBar blocks={blocks} label="Done" /></div>}
          </div>
        ))}
      </div>
      {/* Phone: stacked and pinned like the Add entry Save button, Done first. Desktop: a row, reversed so Done ends up at the right. */}
      <div className="grid gap-2 max-md:border-t max-md:bg-background max-md:px-4 max-md:pt-3 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] md:flex md:flex-row-reverse">
        <Button size="lg" className="h-14 rounded-xl text-base font-semibold md:h-9 md:rounded-md md:text-sm" onClick={onDone}>Done</Button>
        <Button variant="secondary" className="h-12 rounded-xl md:h-9 md:rounded-md" onClick={onAnother}>Add another</Button>
        <Button asChild variant="ghost" className="h-11 md:h-9">
          <Link href={href} onClick={(event) => {
          event.preventDefault();
          onView();
        }}>View in Activity</Link>
        </Button>
      </div>
    </div>
  );
}
