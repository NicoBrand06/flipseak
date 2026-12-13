import "server-only";

// eBay's official Browse API (active listings). Uses an application token
// (client credentials), so no eBay user login is involved.
// Docs: https://developer.ebay.com/api-docs/buy/browse/resources/item_summary/methods/search

const API = process.env.EBAY_API_BASE || "https://api.ebay.com";

export class EbayNotConfigured extends Error {}

export interface ShopListing {
  id: string;
  source: "ebay";
  title: string;
  price: number; // item price, USD
  shipping: number | null; // null = unknown / calculated
  total: number; // price + known shipping
  image: string | null;
  url: string;
  condition: string | null;
  format: "auction" | "buy_it_now";
  bids: number | null;
  ends_at: string | null;
  location: string | null;
  seller_feedback_pct: number | null;
}

export interface ShopQuery {
  q: string;
  maxPrice?: number;
  condition?: "any" | "used" | "new";
  format?: "all" | "buy_it_now" | "auction";
  sort?: "best" | "price" | "newest" | "ending";
  limit?: number;
}

let token: { value: string; expires: number } | null = null;

async function appToken(): Promise<string> {
  // Tolerate stray spaces or quotes pasted around the keys.
  const clean = (v?: string) => v?.trim().replace(/^["'\u201c\u201d\u2018\u2019]+|["'\u201c\u201d\u2018\u2019]+$/g, "");
  const id = clean(process.env.EBAY_CLIENT_ID);
  const secret = clean(process.env.EBAY_CLIENT_SECRET);
  if (!id || !secret) throw new EbayNotConfigured("eBay search isn't set up yet. Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET.");
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const res = await fetch(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let said = "";
    try {
      const e = JSON.parse(body) as { error?: string; error_description?: string };
      said = [e.error, e.error_description].filter(Boolean).join(": ");
    } catch {
      said = body.slice(0, 120);
    }
    // Safe hints only: never the secret itself, just its shape.
    const hint = `ID starts "${id.slice(0, 22)}", secret is ${secret.length} characters${secret.startsWith("PRD-") ? " starting PRD-" : ", not starting PRD-"}`;
    throw new Error(
      res.status === 401 || /invalid_client/.test(body)
        ? `eBay rejected the keys (eBay said: ${said || res.status}; ${hint}). Check they're the Production App ID and Cert ID and that the keyset is enabled.`
        : `eBay sign-in failed (${res.status}${said ? `: ${said}` : ""}).`,
    );
  }
  const d = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: d.access_token, expires: Date.now() + d.expires_in * 1000 };
  return token.value;
}

const SORT: Record<NonNullable<ShopQuery["sort"]>, string | null> = {
  best: null,
  price: "price",
  newest: "newlyListed",
  ending: "endingSoonest",
};

export function buildSearchParams(q: ShopQuery): URLSearchParams {
  const filters: string[] = ["priceCurrency:USD"];
  if (q.maxPrice && q.maxPrice > 0) filters.push(`price:[..${q.maxPrice}]`);
  if (q.condition === "used") filters.push("conditions:{USED}");
  if (q.condition === "new") filters.push("conditions:{NEW}");
  if (q.format === "buy_it_now") filters.push("buyingOptions:{FIXED_PRICE}");
  if (q.format === "auction") filters.push("buyingOptions:{AUCTION}");
  const p = new URLSearchParams({ q: q.q, limit: String(Math.min(q.limit ?? 50, 100)), filter: filters.join(",") });
  const sort = SORT[q.sort ?? "best"];
  if (sort) p.set("sort", sort);
  return p;
}

interface RawItem {
  itemId: string;
  title: string;
  price?: { value: string };
  currentBidPrice?: { value: string };
  shippingOptions?: { shippingCost?: { value: string }; shippingCostType?: string }[];
  image?: { imageUrl: string };
  thumbnailImages?: { imageUrl: string }[];
  itemWebUrl: string;
  condition?: string;
  buyingOptions?: string[];
  bidCount?: number;
  itemEndDate?: string;
  itemLocation?: { city?: string; stateOrProvince?: string; postalCode?: string; country?: string };
  seller?: { feedbackPercentage?: string };
}

export function normalize(it: RawItem): ShopListing | null {
  const isAuction = !!it.buyingOptions?.includes("AUCTION") && !it.buyingOptions?.includes("FIXED_PRICE");
  const price = Number(isAuction ? (it.currentBidPrice?.value ?? it.price?.value) : (it.price?.value ?? it.currentBidPrice?.value));
  if (!Number.isFinite(price) || price <= 0) return null;
  const shipRaw = it.shippingOptions?.[0]?.shippingCost?.value;
  const shipping = shipRaw !== undefined ? Number(shipRaw) : null;
  const loc = it.itemLocation;
  return {
    id: it.itemId,
    source: "ebay",
    title: it.title,
    price,
    shipping: Number.isFinite(shipping) ? shipping : null,
    total: Math.round((price + (Number.isFinite(shipping) ? (shipping as number) : 0)) * 100) / 100,
    image: it.image?.imageUrl ?? it.thumbnailImages?.[0]?.imageUrl ?? null,
    url: it.itemWebUrl,
    condition: it.condition ?? null,
    format: isAuction ? "auction" : "buy_it_now",
    bids: it.bidCount ?? null,
    ends_at: it.itemEndDate ?? null,
    location: loc ? [loc.city, loc.stateOrProvince].filter(Boolean).join(", ") || loc.country || null : null,
    seller_feedback_pct: it.seller?.feedbackPercentage ? Number(it.seller.feedbackPercentage) : null,
  };
}

const cache = new Map<string, { at: number; items: ShopListing[] }>();

export async function searchEbay(q: ShopQuery): Promise<ShopListing[]> {
  const params = buildSearchParams(q);
  const key = params.toString();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.items; // listings change fast; 5 min cache
  const res = await fetch(`${API}/buy/browse/v1/item_summary/search?${params}`, {
    headers: { Authorization: `Bearer ${await appToken()}`, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US" },
  });
  if (!res.ok) throw new Error(`eBay search failed (${res.status}).`);
  const d = (await res.json()) as { itemSummaries?: RawItem[] };
  const items = (d.itemSummaries ?? []).map(normalize).filter((x): x is ShopListing => x !== null);
  cache.set(key, { at: Date.now(), items });
  return items;
}
