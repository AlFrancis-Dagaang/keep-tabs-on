"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** A small photo on an entry's row. The full picture loads only once it is tapped. */
export function PhotoThumb({ id, version, size = 44, label }: { id: string; version: string; size?: number; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={`View photo: ${label}`} onClick={() => setOpen(true)} style={{ width: size, height: size }} className="shrink-0 overflow-hidden rounded-md bg-secondary">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/photos/${id}?size=thumb&v=${version}`} alt="" loading="lazy" className="size-full object-cover" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="w-auto max-w-[90vw] justify-items-center sm:max-w-[90vw]">
          <DialogTitle className="sr-only">{label}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/photos/${id}?v=${version}`} alt={label} className="max-h-[70vh] max-w-[90vw] rounded-md object-contain" />
          <p className="text-sm text-muted-foreground">{label}</p>
          <DialogClose asChild><Button type="button" variant="outline" className="h-11 min-w-11">Close</Button></DialogClose>
        </DialogContent>
      </Dialog>
    </>
  );
}
