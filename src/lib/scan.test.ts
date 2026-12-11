import { describe, expect, it } from "vitest";
import { usageCost } from "./cost";
import { budgetDay, canSpend, listingKey, quickDiscountPct, worthFullCheck, type QuickEstimate } from "./scan";

const q = (est: number | null, confidence: QuickEstimate["confidence"] = "medium"): QuickEstimate => ({
  index: 0, label: "x", est_resale: est, confidence, reason: "",
});

describe("listingKey", () => {
  it("uses the Marketplace item id when there is one", () => {
    expect(listingKey({ title: "a", price: 1, url: "https://www.facebook.com/marketplace/item/123456/?ref=x" })).toBe("fb:123456");
    expect(listingKey({ title: "b", price: 2, url: "https://m.facebook.com/marketplace/item/123456" })).toBe("fb:123456");
  });
  it("falls back to title + price", () => {
    expect(listingKey({ title: "TaylorMade  r7 Driver!", price: 60 })).toBe("t:taylormade r7 driver|60");
  });
});

describe("worthFullCheck", () => {
  it("needs the price far enough under the quick estimate", () => {
    expect(quickDiscountPct(40, 100)).toBe(60);
    expect(worthFullCheck(40, q(100), 50)).toBe(true);
    expect(worthFullCheck(60, q(100), 50)).toBe(false);
  });
  it("asks more of low-confidence estimates", () => {
    expect(worthFullCheck(45, q(100, "low"), 50)).toBe(false);
    expect(worthFullCheck(35, q(100, "low"), 50)).toBe(true);
  });
  it("skips listings with no price or no estimate", () => {
    expect(worthFullCheck(null, q(100), 50)).toBe(false);
    expect(worthFullCheck(10, q(null), 50)).toBe(false);
  });
});

describe("budget", () => {
  it("stops before a step that could pass the cap", () => {
    expect(canSpend(0.85, 0.1, 1)).toBe(true);
    expect(canSpend(0.95, 0.1, 1)).toBe(false);
  });
  it("buckets by local day", () => {
    // 2026-12-12 05:00 UTC is still Dec 11 in Los Angeles
    expect(budgetDay(new Date("2026-12-12T05:00:00Z"), "America/Los_Angeles")).toBe("2026-12-11");
  });
});

describe("usageCost", () => {
  it("prices Haiku tokens plus web searches", () => {
    const c = usageCost("claude-haiku-5-5", { input_tokens: 100_000, output_tokens: 10_000, server_tool_use: { web_search_requests: 3 } });
    expect(c).toBeCloseTo(0.01 + 0.005 + 0.03, 6);
  });
});
