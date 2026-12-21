import { existsSync } from "node:fs";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { extractMessage } from "./extract";
import { fixtures } from "./extract.fixtures";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// A model that answers with the given text; tokens are fixed so usage can be checked.
const answering = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage: { inputTokens: { total: 600, noCache: 600, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 40, text: 40, reasoning: undefined } },
      warnings: [],
    }),
  });
const reply = (fields: object) => answering(JSON.stringify({ isTransaction: true, amount: "1,234.50", direction: "out", date: "2026-12-17", reference: "R123", title: "Puregold", detail: "MariCard debit", ...fields }));

describe("extractMessage with a mocked model", () => {
  it("turns a good answer into centavos, direction, date and reference, and reports tokens", async () => {
    expect(await extractMessage("text", "2026-12-18", { model: reply({}) })).toEqual({
      ok: true, amount: 123450, direction: "out", date: "2026-12-17", dateGuessed: false, reference: "R123", title: "Puregold", detail: "MariCard debit",
      usage: { inputTokens: 600, outputTokens: 40, generationId: null },
    });
  });

  it("still gives a row when the model returns neither a title nor a detail", async () => {
    const result = await extractMessage("text", "2026-12-18", { model: reply({ title: null, detail: null }) });
    expect(result).toMatchObject({ ok: true, amount: 123450, title: null, detail: null });
  });

  it("caps the title at 60 and the detail at 80, and trims and collapses whitespace", async () => {
    const long = await extractMessage("text", "2026-12-18", { model: reply({ title: "T".repeat(100), detail: "D".repeat(100) }) });
    expect(long).toMatchObject({ ok: true, title: "T".repeat(60), detail: "D".repeat(80) });
    const messy = await extractMessage("text", "2026-12-18", { model: reply({ title: "  Pure\n gold   JR ", detail: "   " }) });
    expect(messy).toMatchObject({ ok: true, title: "Pure gold JR", detail: null });
  });

  it("drops a currency sign from the amount", async () => {
    const result = await extractMessage("text", "2026-12-18", { model: reply({ amount: "₱ 99.00" }) });
    expect(result).toMatchObject({ ok: true, amount: 9900 });
  });

  it("gives no row for a message that is not a payment", async () => {
    const result = await extractMessage("text", "2026-12-18", { model: reply({ isTransaction: false, amount: null, direction: null }) });
    expect(result).toMatchObject({ ok: false, reason: "not-a-payment" });
  });

  it("gives no row without an amount, with a zero amount, or without a direction", async () => {
    for (const fields of [{ amount: null }, { amount: "0.00" }, { amount: "abc" }, { direction: null }]) {
      expect(await extractMessage("text", "2026-12-18", { model: reply(fields) })).toMatchObject({ ok: false, reason: "unreadable" });
    }
  });

  it("uses the received date when the message prints none, or the model's date is not a date", async () => {
    for (const date of [null, "Dec 17", "2026-13-45"]) {
      expect(await extractMessage("text", "2026-12-18", { model: reply({ date }) })).toMatchObject({ ok: true, date: "2026-12-18", dateGuessed: true });
    }
  });

  it("gives no row, but still reports tokens, when the model's answer is not the shape asked for", async () => {
    expect(await extractMessage("text", "2026-12-18", { model: answering("not json") })).toEqual({
      ok: false, reason: "unreadable", usage: { inputTokens: 600, outputTokens: 40, generationId: null },
    });
  });
});

// Calls the real model, one email at a time: the free-tier model allows 5 requests a minute, so 15 emails take about 4 minutes.
// Opt in with LIVE_EXTRACT=1 (needs AI_GATEWAY_API_KEY). About $0.002 a run.
describe.skipIf(!process.env.AI_GATEWAY_API_KEY || !process.env.LIVE_EXTRACT)("extractMessage on the real emails", () => {
  it("reads every fixture right", async () => {
    const results: Awaited<ReturnType<typeof extractMessage>>[] = [];
    for (const f of fixtures) {
      if (results.length) await new Promise((resolve) => setTimeout(resolve, 15_000));
      results.push(await extractMessage(f.text, f.receivedOn));
    }
    const lines = fixtures.map((f, i) => {
      const r = results[i];
      const read = r.ok ? `${r.amount} ${r.direction} ${r.date} ref=${r.reference}` : `no row (${r.reason})`;
      const want = f.expected ? `${f.expected.amount} ${f.expected.direction} ${f.expected.date} ref=${f.expected.reference}` : "no row";
      return `${f.id} ${read.replace("ref=#", "ref=") === want ? "ok " : "BAD"} read: ${read} | expected: ${want}`;
    });
    console.log(lines.join("\n"));
    fixtures.forEach((f, i) => {
      const r = results[i];
      if (!f.expected) return expect(r.ok, f.id).toBe(false);
      expect(r.ok, f.id).toBe(true);
      if (!r.ok) return;
      expect({ amount: r.amount, direction: r.direction, date: r.date, reference: r.reference?.replace(/^#/, "") ?? null }, f.id).toEqual(f.expected);
    });
  }, 600_000);
});
