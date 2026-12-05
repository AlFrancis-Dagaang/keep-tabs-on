import { describe, expect, it } from "vitest";
import { fitWithin } from "./photo-size";

describe("fitWithin", () => {
  it("shrinks the long side and keeps the ratio", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 320)).toEqual({ width: 240, height: 320 });
  });
  it("never upscales", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
  it("never returns a zero side", () => {
    expect(fitWithin(10000, 1, 320)).toEqual({ width: 320, height: 1 });
  });
});
