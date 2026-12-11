import { describe, expect, it } from "vitest";
import { fitTitle, listingAsText, suggestPrice } from "./listing";
import type { Comp } from "./types";

const comp = (price: number, included = true): Comp => ({
  id: String(price),
  title: "x",
  price,
  sold_date: null,
  source: "ebay",
  url: null,
  match: "exact",
  verified_link: false,
  included,
});

describe("suggestPrice", () => {
  it("lists ~10% over the median of included comps, ending in .99", () => {
    const s = suggestPrice([comp(100), comp(120), comp(140), comp(999, false)]);
    expect(s).toEqual({ listPrice: 134.99, acceptAtLeast: 120, basedOn: 3 });
  });
  it("rounds cheap items up to the next dollar", () => {
    expect(suggestPrice([comp(12)])?.listPrice).toBe(13.99);
  });
  it("returns null with no included comps", () => {
    expect(suggestPrice([comp(50, false)])).toBeNull();
  });
});

describe("fitTitle", () => {
  it("keeps short titles and squashes spaces", () => {
    expect(fitTitle("  Nike   Dunk Low ")).toBe("Nike Dunk Low");
  });
  it("cuts long titles at a word boundary, max 80", () => {
    const long =
      "TaylorMade Stealth 2 Driver 10.5 Degree Stiff Flex Ventus Red Shaft Right Handed With Headcover Excellent";
    const t = fitTitle(long);
    expect(t.length).toBeLessThanOrEqual(80);
    expect(long.startsWith(t)).toBe(true);
    expect(t.endsWith(" ")).toBe(false);
  });
});

describe("listingAsText", () => {
  it("joins the parts for pasting", () => {
    const txt = listingAsText(
      { title: "T", description: "D", condition: "Used", specifics: [{ name: "Size", value: "M" }] },
      49.99,
    );
    expect(txt).toBe("T\nPrice: $49.99\nCondition: Used\n\nSize: M\n\nD");
  });
});
