import { APICallError } from "ai";
import { z } from "zod";
import { ingestEmail } from "@/lib/ingest";
import { ingestUser } from "@/lib/ingest-auth";

const body = z.object({
  id: z.string().min(1).max(200),
  from: z.string().min(1).max(500),
  receivedAt: z.iso.datetime({ offset: true }),
  text: z.string().min(1).max(500_000), // ingestEmail keeps the first 4000 characters
});

/** One Gmail message from the owner's script. Answers { status }; 402 "budget" tells the script to stop, 502 "error" that this email failed. */
export async function POST(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ status: "invalid" }, { status: 400 });

  try {
    return Response.json({ status: await ingestEmail(userId, parsed.data) });
  } catch (error) {
    const status = APICallError.isInstance(error) ? error.statusCode : undefined;
    console.error("Email ingest failed:", status ?? (error instanceof Error ? error.name : "unknown")); // never the body: it echoes the email
    return status === 402 ? Response.json({ status: "budget" }, { status: 402 }) : Response.json({ status: "error" }, { status: 502 });
  }
}
