import { get } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { transactions } from "@/db/schema";
import { getUserId } from "@/lib/auth/server";
import { withUser } from "@/lib/db";
import { thumbPath } from "@/lib/photo";

const notFound = () => new Response(null, { status: 404 });

/** The entry's photo, streamed from the private store, only to the signed-in user who owns the entry. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return notFound();

  let userId: string;
  try {
    userId = await getUserId();
  } catch {
    return notFound(); // signed out: getUserId redirects by throwing
  }

  const [row] = await withUser(userId, (tx) =>
    tx.select({ photo: transactions.photo }).from(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId))),
  );
  if (!row?.photo) return notFound();

  const thumb = new URL(request.url).searchParams.get("size") === "thumb";
  const result = (thumb && (await get(thumbPath(row.photo), { access: "private" }))) || (await get(row.photo, { access: "private" }));
  if (result?.statusCode !== 200) return notFound();

  return new Response(result.stream, {
    headers: { "Content-Type": result.blob.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400" },
  });
}
