import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import type Anthropic from "@anthropic-ai/sdk";
import { fetchedPages, keepConfirmed, otherStats } from "./otherSites";
import { listingUrlKey, siteForListingUrl } from "./shop";

describe("siteForListingUrl", () => {
  it("recognizes item pages and rejects search/shop pages", () => {
    expect(siteForListingUrl("https://www.depop.com/products/jane-vintage-fur-coat/")).toBe("depop");
    expect(siteForListingUrl("https://poshmark.com/listing/Fur-Coat-64a1b2")).toBe("poshmark");
    expect(siteForListingUrl("https://www.mercari.com/us/item/m12345678/")).toBe("mercari");
    expect(siteForListingUrl("https://www.grailed.com/listings/5551234-fur")).toBe("grailed");
    expect(siteForListingUrl("https://www.etsy.com/listing/123456/vintage-mink")).toBe("etsy");
    expect(siteForListingUrl("https://www.facebook.com/marketplace/item/987654321/")).toBe("marketplace");
    expect(siteForListingUrl("https://www.depop.com/search/?q=fur")).toBeNull();
    expect(siteForListingUrl("https://poshmark.com/closet/jane")).toBeNull();
    expect(siteForListingUrl("https://www.ebay.com/itm/1")).toBeNull();
  });
  it("normalizes URLs so tracking bits don't matter", () => {
    expect(listingUrlKey("https://www.Depop.com/products/a-b/?ref=x")).toBe(listingUrlKey("http://depop.com/products/a-b"));
  });
});

const fetched = (url: string, at = "2026-12-11T23:00:00Z") =>
  ({ type: "web_fetch_tool_result", tool_use_id: "t", caller: { type: "direct" }, content: { type: "web_fetch_result", url, retrieved_at: at, content: {} } }) as unknown as Anthropic.ContentBlock;

describe("keepConfirmed", () => {
  const opened = fetchedPages([
    fetched("https://www.depop.com/products/a-fur/"),
    fetched("https://poshmark.com/listing/b-fur-1"),
    fetched("https://www.mercari.com/us/item/m1/"),
  ]);
  const base = { title: "Fur coat", shipping: null, condition: null, image_url: null, location: null };

  it("keeps only opened, available, priced listings on chosen sites", () => {
    const out = keepConfirmed(
      [
        { ...base, url: "https://www.depop.com/products/a-fur/?utm=1", price: 80, status: "for_sale" as const, image_url: "https://img/x.jpg", shipping: 8 },
        { ...base, url: "https://poshmark.com/listing/b-fur-1", price: 60, status: "sold" as const }, // sold
        { ...base, url: "https://www.depop.com/products/never-opened/", price: 20, status: "for_sale" as const }, // not opened
        { ...base, url: "https://www.mercari.com/us/item/m1/", price: null, status: "for_sale" as const }, // no price
        { ...base, url: "https://www.depop.com/products/a-fur/", price: 80, status: "for_sale" as const }, // duplicate
      ],
      opened,
      ["depop", "poshmark"],
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ source: "depop", price: 80, shipping: 8, total: 88, image: "https://img/x.jpg", checked_at: "2026-12-11T23:00:00Z" });
  });

  it("drops sites that weren't ticked and prices over the max", () => {
    const out = keepConfirmed(
      [
        { ...base, url: "https://www.mercari.com/us/item/m1/", price: 50, status: "for_sale" as const },
        { ...base, url: "https://www.depop.com/products/a-fur/", price: 500, status: "for_sale" as const },
      ],
      opened,
      ["depop"],
      200,
    );
    expect(out).toHaveLength(0);
  });
});

describe("otherStats", () => {
  it("counts shown, sold and unclear pages", () => {
    const opened = fetchedPages([fetched("https://www.depop.com/products/a/"), fetched("https://www.depop.com/products/b/"), fetched("https://www.depop.com/products/c/")]);
    const base = { title: "x", price: 10 };
    const stats = otherStats(
      [
        { ...base, url: "https://www.depop.com/products/a/", status: "for_sale" },
        { ...base, url: "https://www.depop.com/products/b/", status: "sold" },
      ],
      opened,
      1,
    );
    expect(stats).toEqual({ opened: 3, for_sale: 1, sold: 1, unclear: 1 });
  });
});

describe("secondCheckCandidates", () => {
  it("rechecks unclear pages and unopened search hits, never sold, invented or FB links", async () => {
    const { secondCheckCandidates } = await import("./otherSites");
    const opened = fetchedPages([fetched("https://www.depop.com/products/unclear/"), fetched("https://www.depop.com/products/sold/")]);
    const hits = new Set([listingUrlKey("https://www.mercari.com/us/item/m5/"), listingUrlKey("https://www.facebook.com/marketplace/item/1/")]);
    const out = secondCheckCandidates(
      {
        listings: [
          { url: "https://www.depop.com/products/unclear/", title: "A", status: "unclear" },
          { url: "https://www.depop.com/products/sold/", title: "B", status: "sold" },
        ],
        more_candidates: [
          "https://www.mercari.com/us/item/m5/",
          "https://www.mercari.com/us/item/invented/",
          "https://www.facebook.com/marketplace/item/1/",
          "https://www.depop.com/products/sold/",
        ],
      },
      opened,
      hits,
      ["depop", "mercari", "marketplace"],
      new Set(),
    );
    expect(out.map((c) => c.url)).toEqual(["https://www.depop.com/products/unclear/", "https://www.mercari.com/us/item/m5/"]);
  });
});
