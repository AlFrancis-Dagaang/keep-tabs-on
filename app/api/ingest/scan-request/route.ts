import { withUser } from "@/lib/db";
import { ingestUser } from "@/lib/ingest-auth";
import { claimScan } from "@/lib/pending";

/** The script's check for a Scan now press. Answering true clears the request, so a scan that dies does not repeat. */
export async function POST(request: Request) {
  const userId = ingestUser(request);
  if (userId instanceof Response) return userId;

  const requested = await withUser(userId, (tx) => claimScan(tx, userId));
  return Response.json({ requested });
}
