"use client";

import { X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** The full photo: edge to edge on a black screen on a phone, a fixed-width black panel on desktop. The entry's label and a 44px X sit on a bar above, the picture fitted below. */
export function PhotoViewer({ open, onOpenChange, src, label }: { open: boolean; onOpenChange: (open: boolean) => void; src: string; label: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-0 left-0 h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-none border-0 bg-black p-0 text-white sm:max-w-none md:top-1/2 md:left-1/2 md:h-auto md:max-h-[90dvh] md:w-[720px] md:max-w-[90vw] md:-translate-x-1/2 md:-translate-y-1/2 md:grid-rows-[auto_auto] md:rounded-xl"
      >
        <div className="flex min-h-14 items-center gap-2 pr-1 pl-4 pt-[env(safe-area-inset-top)]">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">{label}</DialogTitle>
          <DialogClose aria-label="Close photo" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/15"><X className="size-6" /></DialogClose>
        </div>
        {/* Tapping the black around the picture closes it too. */}
        <div className="grid place-items-center pb-[env(safe-area-inset-bottom)]" onClick={(event) => event.target === event.currentTarget && onOpenChange(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={label} className="size-full object-contain md:h-auto md:max-h-[75dvh]" />
        </div>
      </DialogContent>
    </Dialog>
  );
}
