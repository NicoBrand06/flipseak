import { describe, expect, it } from "vitest";
import { estimateItem, evaluateDeal, maxBuyPrice, median, offerMessage } from "./calc";
import { DEFAULT_SETTINGS } from "./settings";
import type { Comp, Item, Settings } from "./types";

const S: Settings = { ...DEFAULT_SETTINGS, feePct: 10, flatFee: 0, shipping: { ...DEFAULT_SETTINGS.shipping, club: 20, putter: 20 } };

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id, label: `Club ${id}`, category: "club", brand: null, model: null, year: null, club_type: null,
  loft: null, shaft: null, flex: null, handedness: null, condition: null, uncertain_fields: [], notes: null,
  search_query: "q", ...over,
});
const comp = (price: number, included = true): Comp => ({
  id: String(price), title: "t", price, sold_date: null, source: "ebay", url: null, match: "exact",
  verified_link: true, included,
});

describe("median", () => {
  it("handles odd, even, empty and junk", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(median([0, -5, NaN])).toBeNull();
  });
});

describe("estimateItem", () => {
  it("uses only included comps", () => {
    const e = estimateItem(item("a"), [comp(200), comp(220), comp(1000, false)], S);
    expect(e.resale).toBe(210);
    expect(e.fees).toBe(21);
    expect(e.shipping).toBe(20);
    expect(e.netProceeds).toBe(169);
  });
});

describe("maxBuyPrice", () => {
  it("takes the stricter of the two rules", () => {
    // net 169, resale 210: profit rule -> 129, 40%-under rule -> 126
    expect(maxBuyPrice(169, 210, S)).toBe(126);
    // net 60, resale 100: profit rule -> 20, 40%-under rule -> 60
    expect(maxBuyPrice(60, 100, S)).toBe(20);
    expect(maxBuyPrice(10, 50, S)).toBe(0);
  });
});

describe("evaluateDeal", () => {
  const a = item("a");
  const est = estimateItem(a, [comp(200), comp(220), comp(210)], S); // resale 210, net 169, max 126

  it("BUY when asking meets both rules", () => {
    const r = evaluateDeal([a], [est], 80, S);
    expect(r.verdict).toBe("BUY");
    expect(r.netProfit).toBe(89);
    expect(r.discountPct).toBeCloseTo(61.9, 1);
    expect(r.meetsDiscount).toBe(true);
  });

  it("NEGOTIATE when max is >= 70% of asking", () => {
    const r = evaluateDeal([a], [est], 150, S); // 70% = 105, max 126
    expect(r.verdict).toBe("NEGOTIATE");
    expect(r.targetOffer).toBe(125);
  });

  it("PASS when max is under 70% of asking", () => {
    const r = evaluateDeal([a], [est], 190, S); // 70% = 133 > 126
    expect(r.verdict).toBe("PASS");
  });

  it("NEED_COMPS when any item has no comps", () => {
    const b = item("b");
    const r = evaluateDeal([a, b], [est, estimateItem(b, [], S)], 50, S);
    expect(r.verdict).toBe("NEED_COMPS");
  });

  it("sums bundle parts", () => {
    const b = item("b", { category: "putter" });
    const estB = estimateItem(b, [comp(100)], S); // 100 - 10 - 20 = 70
    const r = evaluateDeal([a, b], [est, estB], 100, S); // resale 310, net 239, max min(199, 186) = 186
    expect(r.netProceeds).toBe(239);
    expect(r.maxBuyPrice).toBe(186);
    expect(r.verdict).toBe("BUY");
    expect(r.lowConfidence.join(" ")).toContain("Only 1 comp");
  });
});

describe("offerMessage", () => {
  it("mentions the item or the bundle", () => {
    expect(offerMessage([item("a")], 80)).toContain("the Club a");
    expect(offerMessage([item("a"), item("b")], 80)).toContain("for everything together");
  });
});
