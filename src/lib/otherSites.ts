import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODEL } from "./claude";
import { usageCost } from "./cost";
import type { ShopListing } from "./ebay";
import { listingUrlKey, SEARCH_SITES, siteForListingUrl, type SearchSiteId } from "./shop";

// Listings from sites with no public search API (Depop, Poshmark, Mercari,
// Grailed, Etsy, FB Marketplace). Claude searches the web limited to those
// sites, then OPENS each listing page to confirm it is still for sale at that
// price. Only listings whose page was actually opened, and that read as
// available, come back. No logins, no scraping of search pages.

const apiKey = process.env.ANTHROPIC_API_KEY?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "");
const client = new Anthropic(apiKey ? { apiKey } : {});

/** Pages opened per search. Each one costs tokens, so keep it small. */
const MAX_FETCHES = Number(process.env.OTHER_SITES_MAX_FETCHES || 10);

const SYSTEM = `You find items FOR SALE RIGHT NOW on resale sites, for a deal-finding app.

Steps:
1. Use web_search to find individual listing pages for the query on the allowed sites. Only individual item pages count (for example depop.com/products/..., poshmark.com/listing/..., mercari.com/us/item/..., grailed.com/listings/..., etsy.com/listing/..., facebook.com/marketplace/item/...). Skip search pages, shop pages, closets and articles.
2. Pick the most promising candidates (spread across the sites), and OPEN each one with web_fetch. You must open a page before you report it.
3. From each opened page, read whether it is still for sale. Mark available=false if the page says sold, sold out, no longer available, reserved, pending, "this item has been removed", or the page did not load properly. If you can't tell, mark available=false.

Rules:
- Price = the current asking price shown on the opened page, in USD, number only. Not a "was" price.
- shipping = shipping cost if the page shows it (0 for free), else null.
- image_url = the main product photo URL if it appears in the page, else null. Never invent one.
- Never report a URL you did not open. Never guess a price.
- Finish with ONLY a JSON object, no other text:
{"listings":[{"url":"...","title":"...","price":0,"shipping":null,"condition":null,"image_url":null,"location":null,"available":true}]}`;

const OutSchema = z.object({
  listings: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      price: z.number().nullable(),
      shipping: z.number().nullable().optional(),
      condition: z.string().nullable().optional(),
      image_url: z.string().nullable().optional(),
      location: z.string().nullable().optional(),
      available: z.boolean(),
    }),
  ),
});

export interface OtherListing extends Omit<ShopListing, "source"> {
  source: SearchSiteId;
  checked_at: string; // when FlipSeak opened the page and saw it for sale
}

/** Pull the JSON object out of the model's last text. */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return { listings: [] };
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return { listings: [] };
  }
}

/** Pages Claude actually opened, by normalized URL, with when they were fetched. */
export function fetchedPages(blocks: Anthropic.ContentBlock[]): Map<string, string> {
  const pages = new Map<string, string>();
  for (const b of blocks) {
    if (b.type !== "web_fetch_tool_result") continue;
    const c = b.content;
    if (c.type === "web_fetch_result" && c.url) pages.set(listingUrlKey(c.url), c.retrieved_at || new Date().toISOString());
  }
  return pages;
}

/** Keep only listings that were opened, are on a chosen site, read as available, and have a price. */
export function keepConfirmed(
  raw: z.infer<typeof OutSchema>["listings"],
  opened: Map<string, string>,
  sites: SearchSiteId[],
  maxPrice?: number,
): OtherListing[] {
  const out: OtherListing[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const site = siteForListingUrl(r.url);
    const key = listingUrlKey(r.url);
    const checked = opened.get(key);
    if (!site || !sites.includes(site) || !checked || !r.available || seen.has(key)) continue;
    if (r.price === null || !Number.isFinite(r.price) || r.price <= 0) continue;
    if (maxPrice && r.price > maxPrice) continue;
    seen.add(key);
    const shipping = typeof r.shipping === "number" && r.shipping >= 0 ? r.shipping : null;
    out.push({
      id: `${site}:${key}`,
      source: site,
      title: r.title.slice(0, 200),
      price: Math.round(r.price * 100) / 100,
      shipping,
      total: Math.round((r.price + (shipping ?? 0)) * 100) / 100,
      image: r.image_url && /^https:\/\//.test(r.image_url) ? r.image_url : null,
      url: r.url,
      condition: r.condition ?? null,
      format: "buy_it_now",
      bids: null,
      ends_at: null,
      location: r.location ?? null,
      seller_feedback_pct: null,
      checked_at: checked,
    });
  }
  return out;
}

// Short cache so a repeat search (or a page refresh) doesn't pay again. Kept
// short on purpose: listings sell.
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; listings: OtherListing[] }>();

export async function searchOtherSites(opts: {
  q: string;
  sites: SearchSiteId[];
  maxPrice?: number;
  condition?: "any" | "used" | "new";
}): Promise<{ listings: OtherListing[]; cost_usd: number; cached: boolean }> {
  const sites = SEARCH_SITES.filter((s) => opts.sites.includes(s.id));
  if (sites.length === 0) return { listings: [], cost_usd: 0, cached: false };
  const cacheKey = JSON.stringify([opts.q.toLowerCase(), sites.map((s) => s.id).sort(), opts.maxPrice, opts.condition]);
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return { listings: hit.listings, cost_usd: 0, cached: true };

  const domains = sites.map((s) => s.domain);
  const tools: Anthropic.ToolUnion[] = [
    { type: "web_search_20260318", name: "web_search", max_uses: Math.min(sites.length + 1, 6), allowed_domains: domains },
    // use_cache: false so "still for sale" is read from the live page, not a cached copy.
    { type: "web_fetch_20260318", name: "web_fetch", max_uses: MAX_FETCHES, allowed_domains: domains, max_content_tokens: 4000, use_cache: false },
  ];
  const ask = [
    `Query: ${opts.q}`,
    `Sites: ${sites.map((s) => s.name).join(", ")}`,
    opts.maxPrice ? `Max price: $${opts.maxPrice}` : null,
    opts.condition && opts.condition !== "any" ? `Condition: ${opts.condition}` : null,
    `Open up to ${MAX_FETCHES} listing pages.`,
  ]
    .filter(Boolean)
    .join("\n");

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: ask }];
  const blocks: Anthropic.ContentBlock[] = [];
  let cost = 0;
  let response: Anthropic.Message | null = null;
  for (let i = 0; i < 4; i++) {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 6000,
      system: SYSTEM,
      output_config: { effort: "low" },
      tools,
      messages,
    });
    blocks.push(...response.content);
    cost += usageCost(MODEL, response.usage);
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }
  if (!response || response.stop_reason === "refusal") return { listings: [], cost_usd: cost, cached: false };

  const finalText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const parsed = OutSchema.safeParse(extractJson(finalText));
  const listings = parsed.success ? keepConfirmed(parsed.data.listings, fetchedPages(blocks), opts.sites, opts.maxPrice) : [];
  cache.set(cacheKey, { at: Date.now(), listings });
  return { listings, cost_usd: cost, cached: false };
}
