import { cn } from "cn";

const block = "rounded-xl bg-muted motion-safe:animate-pulse";

/** Suspense fallback: the page's own shape (phone: hero and card rows; desktop: header, cards and table rows) with a soft pulse, still under reduced motion. */
export function LoadingBar() {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">Loading</span>
      <div aria-hidden className="space-y-2">
        <div className={cn(block, "-mx-4 -mt-6 h-44 rounded-t-none rounded-b-[28px] md:hidden")} />
        <div className={cn(block, "hidden h-8 w-48 md:block")} />
        <div className="hidden grid-cols-4 gap-3 py-4 md:grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={cn(block, "h-24")} />
          ))}
        </div>
        <div className={cn(block, "my-4 h-4 w-28 rounded-md")} />
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={cn(block, "h-16 rounded-2xl")} />
        ))}
      </div>
    </div>
  );
}
