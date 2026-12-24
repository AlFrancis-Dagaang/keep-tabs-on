// USD per million tokens, from the Vercel AI Gateway price list checked on 2026-12-23. One row per model the app calls; add a row when `MODEL` changes.
export const prices: Record<string, { input: number; output: number }> = {
  "mistral/mistral-5-nano": { input: 0.105, output: 0.3 },
};

/** The list price of a call in USD, or null for a model with no row. Missing token counts count as 0. */
export function modelCost(model: string, inputTokens: number | null, outputTokens: number | null): number | null {
  const price = prices[model];
  return price ? ((inputTokens ?? 0) * price.input + (outputTokens ?? 0) * price.output) / 1_000_000 : null;
}

export const usd = (amount: number) => `$${amount.toFixed(4)}`;
