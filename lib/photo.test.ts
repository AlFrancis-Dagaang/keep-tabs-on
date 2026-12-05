import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accounts, transactions } from "../db/schema";
import { withUser } from "./db";
import { deletePhoto, maxPhotoBytes, savePhoto, thumbPath } from "./photo";

vi.mock("@vercel/blob", () => ({ put: vi.fn(), del: vi.fn(), get: vi.fn() }));
const { put, del } = await import("@vercel/blob");

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const jpeg = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const png = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3];
const file = (bytes: number[], type: string, name = "a.jpg") => new File([new Uint8Array(bytes)], name, { type });
const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeEach(() => vi.resetAllMocks());

describe("thumbPath", () => {
  it("puts -thumb before the extension", () => {
    expect(thumbPath("u/a/b/x.jpg")).toBe("u/a/b/x-thumb.jpg");
    expect(thumbPath("u/a.b/x")).toBe("u/a.b/x-thumb");
  });
});

describe("savePhoto validation", () => {
  it("does nothing without a file or removePhoto", async () => {
    expect(await savePhoto(randomUUID(), randomUUID(), form({ photo: new File([], "") }))).toEqual({});
    expect(put).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it("rejects a wrong declared type, a too big file, and wrong first bytes", async () => {
    const [u, e] = [randomUUID(), randomUUID()];
    expect((await savePhoto(u, e, form({ photo: file(jpeg, "image/gif") }))).error).toMatch(/isn't a JPEG/);
    expect((await savePhoto(u, e, form({ photo: file(new Array(maxPhotoBytes + 1).fill(0xff), "image/jpeg") }))).error).toMatch(/too big/);
    expect((await savePhoto(u, e, form({ photo: file([...Buffer.from("hello world")], "image/jpeg") }))).error).toMatch(/isn't a JPEG/);
    expect((await savePhoto(u, e, form({ photo: file(png, "image/jpeg") }))).error).toMatch(/isn't a JPEG/); // declared type must match the bytes
    expect(put).not.toHaveBeenCalled();
  });
});

describe("deletePhoto", () => {
  it("is a no-op for null and swallows delete errors", async () => {
    await deletePhoto(null);
    expect(del).not.toHaveBeenCalled();
    vi.mocked(del).mockRejectedValue(new Error("boom"));
    await expect(deletePhoto("u/a/b/x.jpg")).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(["u/a/b/x.jpg", "u/a/b/x-thumb.jpg"]);
  });
});

// Runs against the real database as app_user; Blob is mocked.
describe.skipIf(!process.env.DATABASE_URL)("savePhoto with the database", () => {
  async function seed() {
    const userId = randomUUID();
    const [account] = await withUser(userId, (tx) => tx.insert(accounts).values({ userId, name: "Photo test" }).returning());
    const [entry] = await withUser(userId, (tx) =>
      tx.insert(transactions).values({ userId, type: "income", amount: 100, date: "2026-11-11", accountId: account.id }).returning(),
    );
    const clean = () =>
      withUser(userId, async (tx) => {
        await tx.delete(transactions).where(eq(transactions.accountId, account.id));
        await tx.delete(accounts).where(eq(accounts.id, account.id));
      });
    const photo = async (as = userId) => (await withUser(as, (tx) => tx.select({ photo: transactions.photo }).from(transactions).where(eq(transactions.id, entry.id))))[0];
    return { userId, entry, clean, photo };
  }

  it("uploads both files privately, records the path, then removes and replaces", async () => {
    const { userId, entry, clean, photo } = await seed();
    try {
      expect(await savePhoto(userId, entry.id, form({ photo: file(jpeg, "image/jpeg"), thumb: file(jpeg, "image/jpeg") }))).toEqual({});
      expect(put).toHaveBeenCalledTimes(2);
      const [path] = vi.mocked(put).mock.calls[0];
      expect(path).toMatch(new RegExp(`^u/${userId}/${entry.id}/[0-9a-f-]{36}\\.jpg$`));
      expect(vi.mocked(put).mock.calls[1][0]).toBe(thumbPath(path));
      expect(vi.mocked(put).mock.calls.every((c) => (c[2] as { access: string }).access === "private")).toBe(true);
      expect((await photo())?.photo).toBe(path); // round-trips under withUser

      // a stranger cannot see the entry, so the route would 404
      expect(await photo(randomUUID())).toBeUndefined();

      // replacing deletes the old pair after the update
      expect(await savePhoto(userId, entry.id, form({ photo: file(png, "image/png") }))).toEqual({});
      expect(del).toHaveBeenCalledWith([path, thumbPath(path)]);
      const replaced = (await photo())?.photo;
      expect(replaced).toMatch(/\.png$/);

      vi.mocked(del).mockClear();
      expect(await savePhoto(userId, entry.id, form({ removePhoto: "1" }))).toEqual({});
      expect((await photo())?.photo).toBeNull();
      expect(del).toHaveBeenCalledWith([replaced, thumbPath(replaced!)]);
    } finally {
      await clean();
    }
  });

  it("keeps the entry and says so when the upload fails", async () => {
    const { userId, entry, clean, photo } = await seed();
    try {
      vi.mocked(put).mockRejectedValue(new Error("no token"));
      expect(await savePhoto(userId, entry.id, form({ photo: file(jpeg, "image/jpeg") }))).toEqual({
        error: "Saved, but the photo didn't upload. Open the entry and add it again.",
      });
      expect((await photo())?.photo).toBeNull();
    } finally {
      await clean();
    }
  });

  it("deletes what it uploaded when the entry is not the user's", async () => {
    const { entry, clean } = await seed();
    try {
      const result = await savePhoto(randomUUID(), entry.id, form({ photo: file(jpeg, "image/jpeg") }));
      expect(result.error).toMatch(/^Saved, but the photo didn't upload/);
      expect(del).toHaveBeenCalledTimes(1);
    } finally {
      await clean();
    }
  });
});
