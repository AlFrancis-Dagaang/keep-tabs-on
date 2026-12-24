import { and, count, eq, gte, sql, sum } from "drizzle-orm";
import { aiUsage } from "@/db/schema";
import { modelCost, usd } from "@/lib/ai-price";
import type { Tx } from "@/lib/db";

const dayStart = sql`(date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila')`;
const monthStart = sql`(date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila')`;

/** One block: a line per feature (calls, tokens, list price) and a total. The window is compared in SQL at Manila time. */
async function block(tx: Tx, userId: string, title: string, since: ReturnType<typeof sql>): Promise<string> {
  const rows = await tx.select({ feature: aiUsage.feature, model: aiUsage.model, calls: count(), input: sum(aiUsage.inputTokens), output: sum(aiUsage.outputTokens) })
    .from(aiUsage).where(and(eq(aiUsage.userId, userId), gte(aiUsage.createdAt, since))).groupBy(aiUsage.feature, aiUsage.model).orderBy(aiUsage.feature);
  if (rows.length === 0) return `${title}: no calls`;
  let total = 0;
  const lines = rows.map((row) => {
    const cost = modelCost(row.model, Number(row.input ?? 0), Number(row.output ?? 0));
    total += cost ?? 0;
    return `${row.feature}: ${row.calls} calls · ${Number(row.input ?? 0).toLocaleString("en-US")} in · ${Number(row.output ?? 0).toLocaleString("en-US")} out · ${cost === null ? "no price" : usd(cost)}`;
  });
  return [`${title}: ${usd(total)}`, ...lines].join("\n");
}

/** What the model calls cost today and this month, at list price (the free credit means nothing is charged). */
export async function costText(tx: Tx, userId: string): Promise<string> {
  return [await block(tx, userId, "Today", dayStart), "", await block(tx, userId, "This month", monthStart)].join("\n");
}
