"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { fitWithin } from "@/lib/photo-size";

/** The picture is shrunk here, so the form posts about 300 KB and the camera's location data is dropped. */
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

function fill(input: HTMLInputElement | null, blob: Blob, name: string) {
  const files = new DataTransfer();
  files.items.add(new File([blob], name, { type: "image/jpeg" }));
  input!.files = files.files;
}

/** An optional photo for an entry. Posts `photo` and `thumb` (shrunk JPEGs) when one is picked, and `removePhoto` after Remove. */
export function PhotoField({ current }: { current?: { id: string; version: string } | null }) {
  const pick = useRef<HTMLInputElement>(null);
  const full = useRef<HTMLInputElement>(null);
  const thumb = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState("");
  const saved = current && !removed ? `/api/photos/${current.id}?size=thumb&v=${current.version}` : null;
  const preview = picked ?? saved;

  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked); }, [picked]);

  async function choose(file: File | undefined) {
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const [big, small] = await Promise.all([shrink(bitmap, 1600, 0.8), shrink(bitmap, 320, 0.7)]);
      bitmap.close();
      fill(full.current, big, "photo.jpg");
      fill(thumb.current, small, "thumb.jpg");
      setPicked(URL.createObjectURL(small));
      setRemoved(false);
      setError("");
    } catch {
      setError("That picture can't be read. Pick a JPEG or PNG.");
    }
    if (pick.current) pick.current.value = "";
  }

  function remove() {
    if (full.current) full.current.value = "";
    if (thumb.current) thumb.current.value = "";
    setPicked(null);
    setRemoved(true);
  }

  return (
    <div className="grid gap-2">
      <Label>Photo (optional)</Label>
      {/* no capture attribute: phones then offer the camera or the gallery */}
      <input ref={pick} type="file" accept="image/*" className="hidden" onChange={(event) => choose(event.target.files?.[0])} />
      <input ref={full} type="file" name="photo" className="hidden" tabIndex={-1} />
      <input ref={thumb} type="file" name="thumb" className="hidden" tabIndex={-1} />
      {removed && <input type="hidden" name="removePhoto" value="1" />}
      {preview ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Photo preview" className="size-18 rounded-md border object-cover" />
          <Button type="button" variant="outline" className="h-11" onClick={() => pick.current?.click()}>Replace</Button>
          <Button type="button" variant="outline" className="h-11" onClick={remove}>Remove</Button>
        </div>
      ) : (
        <button type="button" onClick={() => pick.current?.click()} className="flex h-20 w-full items-center justify-center gap-3 rounded-md border-2 border-dashed border-primary/40 bg-primary/5 text-base font-medium text-foreground hover:bg-primary/10 active:bg-primary/15">
          <Camera className="size-7 text-primary" />Add a photo
        </button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
