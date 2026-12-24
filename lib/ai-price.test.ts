import { describe, expect, it } from "vitest";
import { modelCost, prices, usd } from "./ai-price";
import { MODEL } from "./extract";

describe("ai price", () => {
  it("has a price for the model the app calls", () => {
    expect(prices[MODEL]).toEqual({ input: 0.105, output: 0.3 }); // Gateway list price, 2026-12-23
  });

  it("prices tokens per million, counting missing tokens as 0, and gives null for an unknown model", () => {
    expect(modelCost(MODEL, 1_000_000, 1_000_000)).toBeCloseTo(0.405, 10);
    expect(modelCost(MODEL, 2_000, null)).toBeCloseTo(0.00021, 10);
    expect(modelCost("other/model", 100, 100)).toBeNull();
  });

  it("shows four decimals", () => {
    expect(usd(0.00027)).toBe("$0.0003");
  });
});
