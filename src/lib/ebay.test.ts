import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { buildSearchParams, normalize } from "./ebay";

describe("buildSearchParams", () => {
  it("turns filters into eBay's filter syntax", () => {
    const p = buildSearchParams({ q: "fur coat", maxPrice: 150, condition: "used", format: "buy_it_now", sort: "price" });
    expect(p.get("q")).toBe("fur coat");
    expect(p.get("filter")).toBe("priceCurrency:USD,price:[..150],conditions:{USED},buyingOptions:{FIXED_PRICE}");
    expect(p.get("sort")).toBe("price");
  });
});

describe("normalize", () => {
  it("uses the current bid for auctions and adds shipping", () => {
    const l = normalize({
      itemId: "v1|1|0", title: "Mink coat", itemWebUrl: "https://ebay.com/itm/1",
      currentBidPrice: { value: "45.00" }, price: { value: "45.00" }, buyingOptions: ["AUCTION"], bidCount: 3,
      shippingOptions: [{ shippingCost: { value: "12.50" } }], itemLocation: { city: "Reno", stateOrProvince: "NV" },
    });
    expect(l).toMatchObject({ price: 45, shipping: 12.5, total: 57.5, format: "auction", bids: 3, location: "Reno, NV" });
  });
  it("drops items without a price", () => {
    expect(normalize({ itemId: "x", title: "t", itemWebUrl: "u" })).toBeNull();
  });
});
