import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./defaults";
import { dealScore, OTHER_SITES, priceScore } from "./shop";

describe("dealScore", () => {
  it("flags a deal only when both rules pass", () => {
    // resale 200: fees 27.6, medium ship 12 -> 200-27.6-12-80 = 80 profit, 60% under
    expect(dealScore(80, 200, DEFAULT_SETTINGS)).toEqual({ discountPct: 60, estProfit: 80, isDeal: true });
    // 40% under but only ~$4 profit
    expect(dealScore(30, 50, DEFAULT_SETTINGS).isDeal).toBe(false);
    // over resale
    expect(dealScore(250, 200, DEFAULT_SETTINGS).discountPct).toBe(-25);
  });
});

describe("OTHER_SITES", () => {
  it("encodes the search", () => {
    expect(OTHER_SITES.find((s) => s.id === "poshmark")!.url("fur coat & hat")).toBe("https://poshmark.com/search?query=fur%20coat%20%26%20hat");
  });
});

describe("eBay challenge hash (spec example shape)", () => {
  it("hashes challenge + token + endpoint in that order", () => {
    const h = createHash("sha256").update("abc").update("tok").update("https://x.y/z").digest("hex");
    expect(h).toBe(createHash("sha256").update("abctokhttps://x.y/z").digest("hex"));
  });
});

describe("priceScore (buying for myself)", () => {
  it("ignores fees and profit, only compares to the typical price", () => {
    expect(priceScore(75, 100, DEFAULT_SETTINGS)).toEqual({ discountPct: 25, isDeal: true });
    expect(priceScore(90, 100, DEFAULT_SETTINGS)).toEqual({ discountPct: 10, isDeal: false });
  });
});
