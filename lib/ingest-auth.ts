import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The owner's user id when the request carries the shared secret, else the 401 or 503 Response to return. Fails closed when either env value is unset. */
export function ingestUser(request: Request): string | Response {
  const secret = process.env.INGEST_SECRET;
  const userId = process.env.INGEST_USER_ID;
  if (!secret || !userId) return Response.json({ status: "unavailable" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  // Hashing first gives both sides the same length, as timingSafeEqual needs.
  if (!timingSafeEqual(digest(given), digest(secret))) return Response.json({ status: "unauthorized" }, { status: 401 });
  return userId;
}
