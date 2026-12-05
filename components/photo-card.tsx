"use client";

import { Camera } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { cn } from "cn";
import { setEntryPhoto } from "@/app/(app)/activity/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PhotoViewer } from "@/components/photo-viewer";
import { fitWithin } from "@/lib/photo-size";

/** Same shrink-on-device step as PhotoField: about 300 KB posted, the camera's location data dropped. */
async function shrink(bitmap: ImageBitmap, longSide: number, quality: number) {
  const size = fitWithin(bitmap.width, bitmap.height, longSide);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  if (!blob) throw new Error("encode failed");
  return blob;
}

/** The entry page's photo: large with Replace and Remove, or an Add tile. Every change saves at once. `photo` is the stored pathname or null. */
export function PhotoCard({ id, photo, label }: { id: string; photo: string | null; label: string }) {
  const pick = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function save(formData: FormData) {
    formData.set("id", id);
    start(async () => setError((await setEntryPhoto(formData)).error ?? ""));
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const [big, small] = await Promise.all([shrink(bitmap, 1600, 0.8), shrink(bitmap, 320, 0.7)]);
      bitmap.close();
      const formData = new FormData();
      formData.set("photo", new File([big], "photo.jpg", { type: "image/jpeg" }));
      formData.set("thumb", new File([small], "thumb.jpg", { type: "image/jpeg" }));
      save(formData);
    } catch {
      setError("That picture can't be read. Pick a JPEG or PNG.");
    }
    if (pick.current) pick.current.value = "";
  }

  const src = photo && `/api/photos/${id}?v=${photo.slice(-10)}`;
  return (
    <div className="grid gap-2">
      {/* no capture attribute: phones then offer the camera or the gallery */}
      <input ref={pick} type="file" accept="image/*" className="hidden" onChange={(event) => choose(event.target.files?.[0])} />
      <div className={cn("relative", pending && "opacity-60")} aria-busy={pending}>
        {src ? (
          <>
            <button type="button" aria-label={`View photo: ${label}`} onClick={() => setOpen(true)} className="block aspect-4/3 w-full overflow-hidden rounded-2xl border bg-secondary">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={label} className="size-full object-cover" />
            </button>
            <div className="absolute right-2.5 bottom-2.5 left-2.5 flex gap-2">
              <Button type="button" variant="secondary" disabled={pending} className="h-11 flex-1" onClick={() => pick.current?.click()}>Replace</Button>
              <Button type="button" variant="secondary" disabled={pending} className="h-11 flex-1" onClick={() => setConfirming(true)}>Remove photo</Button>
            </div>
            <PhotoViewer open={open} onOpenChange={setOpen} src={src} label={label} />
            <Dialog open={confirming} onOpenChange={setConfirming}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Remove this photo?</DialogTitle>
                  <DialogDescription>{label}. The photo is deleted; the entry stays. This can&apos;t be undone.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
                  <Button variant="destructive" onClick={() => { const formData = new FormData(); formData.set("removePhoto", "1"); save(formData); setConfirming(false); }}>Remove photo</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        ) : (
          <button type="button" disabled={pending} onClick={() => pick.current?.click()} className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed bg-surface p-4 text-center font-medium hover:bg-accent">
            <span className="flex items-center gap-2"><Camera className="size-5" />Add a photo</span>
            <span className="text-xs font-normal text-muted-foreground">Take one or choose from your gallery</span>
          </button>
        )}
        {pending && <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm font-medium">Saving…</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
