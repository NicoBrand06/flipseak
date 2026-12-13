import { describe, expect, it } from "vitest";
import { parseProductJsonLd, parseRobots, robotsAllows } from "./pageCheck";

const page = (ld: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`;

describe("parseProductJsonLd", () => {
  it("reads name, USD price, image and in-stock", () => {
    const f = parseProductJsonLd(
      page({ "@context": "https://schema.org", "@type": "Product", name: "Mink coat", image: ["https://img.example/1.jpg"], offers: { "@type": "Offer", price: "180.00", priceCurrency: "USD", availability: "https://schema.org/InStock" } }),
    );
    expect(f).toEqual({ title: "Mink coat", price: 180, image: "https://img.example/1.jpg", availability: "in_stock" });
  });
  it("detects sold out, inside an @graph", () => {
    const f = parseProductJsonLd(page({ "@graph": [{ "@type": "WebPage" }, { "@type": "Product", name: "x", offers: [{ price: 50, priceCurrency: "USD", availability: "http://schema.org/SoldOut" }] }] }));
    expect(f?.availability).toBe("sold");
  });
  it("treats missing availability as unknown and non-USD price as null", () => {
    const f = parseProductJsonLd(page({ "@type": "Product", name: "x", offers: { price: 50, priceCurrency: "GBP" } }));
    expect(f).toMatchObject({ availability: "unknown", price: null });
  });
  it("returns null without product data", () => {
    expect(parseProductJsonLd("<html>no data</html>")).toBeNull();
  });
});

describe("robots.txt", () => {
  const rules = parseRobots(`User-agent: Googlebot
Disallow: /private
User-agent: *
Disallow: /search
Disallow: /*?ref=
Disallow: /checkout$
`);
  it("keeps only rules for every crawler", () => {
    expect(rules).toEqual(["/search", "/*?ref=", "/checkout$"]);
  });
  it("allows listing pages and blocks disallowed ones", () => {
    expect(robotsAllows(rules, "/products/mink-coat/")).toBe(true);
    expect(robotsAllows(rules, "/private/x")).toBe(true);
    expect(robotsAllows(rules, "/search/?q=fur")).toBe(false);
    expect(robotsAllows(rules, "/checkout")).toBe(false);
    expect(robotsAllows(rules, "/checkout/step")).toBe(true);
  });
});
