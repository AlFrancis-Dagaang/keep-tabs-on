import { del, put } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { transactions } from "../db/schema";
import { withUser } from "./db";

// The contract for a photo on an entry (T-38). Form fields: `photo` (the full file), `thumb` (a small copy) and `removePhoto` ("1").
// `transactions.photo` holds the full photo's pathname in the private Blob store, or null; the thumbnail sits at the same path with "-thumb" before the extension.
// The route is GET /api/photos/[id] (full) and /api/photos/[id]?size=thumb.

export const maxPhotoBytes = 1_500_000;
export const photoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const maxThumbBytes = 200_000;
const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
type PhotoType = (typeof photoTypes)[number];

/** The thumbnail's pathname: "-thumb" before the extension. */
export function thumbPath(pathname: string) {
  return pathname.replace(/(\.[^./]+)?$/, "-thumb$1");
}

/** The type the file's first bytes show, whatever the browser declared. */
function sniff(b: Uint8Array): PhotoType | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** The file's bytes and real type, or what is wrong with it in plain words. */
async function check(file: File, max: number): Promise<{ bytes: Buffer; type: PhotoType } | string> {
  if (file.size > max) return "That photo is too big. Pick a smaller one.";
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type || file.type !== type) return "That file isn't a JPEG, PNG or WebP picture. Pick another one.";
  return { bytes, type };
}

/** Sets the entry's photo and returns the previous one, or undefined when the entry is not this user's. */
async function setPhoto(userId: string, entryId: string, photo: string | null) {
  return withUser(userId, async (tx) => {
    const [row] = await tx.select({ photo: transactions.photo }).from(transactions).where(and(eq(transactions.id, entryId), eq(transactions.userId, userId)));
    if (!row) return undefined;
    await tx.update(transactions).set({ photo }).where(and(eq(transactions.id, entryId), eq(transactions.userId, userId)));
    return { old: row.photo };
  });
}

/** Stores the posted photo and thumbnail, or removes the photo, after the entry itself is saved. Never throws. */
export async function savePhoto(userId: string, entryId: string, formData: FormData): Promise<{ error?: string }> {
  const file = formData.get("photo");
  const thumb = formData.get("thumb");
  if (!(file instanceof File) || file.size === 0) {
    if (formData.get("removePhoto") !== "1") return {};
    try {
      const done = await setPhoto(userId, entryId, null);
      await deletePhoto(done?.old ?? null);
      return {};
    } catch {
      return { error: "Saved, but the photo couldn't be removed. Open the entry and try again." };
    }
  }

  const full = await check(file, maxPhotoBytes);
  if (typeof full === "string") return { error: full };
  const small = thumb instanceof File && thumb.size > 0 ? await check(thumb, maxThumbBytes) : null; // a bad thumbnail just means none

  const path = `u/${userId}/${entryId}/${crypto.randomUUID()}.${extensions[full.type]}`;
  try {
    await put(path, full.bytes, { access: "private", contentType: full.type });
    if (small && typeof small !== "string") await put(thumbPath(path), small.bytes, { access: "private", contentType: small.type });
    const done = await setPhoto(userId, entryId, path);
    if (!done) throw new Error("entry not found");
    await deletePhoto(done.old);
    return {};
  } catch {
    await deletePhoto(path); // nothing points at these files, so they are only clutter
    return { error: "Saved, but the photo didn't upload. Open the entry and add it again." };
  }
}

/** Deletes the photo and its thumbnail from the store; best effort, never throws. */
export async function deletePhoto(pathname: string | null): Promise<void> {
  if (!pathname) return;
  try {
    await del([pathname, thumbPath(pathname)]);
  } catch {}
}
