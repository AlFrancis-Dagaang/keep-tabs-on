"use client";

import { useRouter } from "next/navigation";
import { TableRow } from "@/components/ui/table";

/** A table row that opens `href` when clicked anywhere that is not itself a control; the name inside stays a real link for keyboard and new tabs. */
export function LinkRow({ href, ...props }: React.ComponentProps<typeof TableRow> & { href: string }) {
  const router = useRouter();
  return (
    <TableRow
      {...props}
      className="cursor-pointer"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        // A dialog or menu opened from the row renders in a portal but its clicks still bubble here.
        if (!event.currentTarget.contains(target) || target.closest("a, button, summary, details, input, [role=menu], [role=dialog]")) return;
        router.push(href);
      }}
    />
  );
}
