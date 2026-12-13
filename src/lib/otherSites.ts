import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODEL } from "./claude";
import { usageCost } from "./cost";
import type { ShopListing } from "./ebay";
import { checkListingPage } from "./pageCheck";
import { listingUrlKey, SEARCH_SITES, siteForListingUrl, type SearchSiteId } from "./shop";

// Listings from sites with no public search API (Depop, Poshmark, Mercari,
// Grailed, Etsy, FB Marketplace). Claude searches the web limited to those
// sites, then OPENS each listing page to confirm it is still for sale at that
// price. Only listings whose page was actually opened, and that read as
// available, come back. No logins, no scraping of search pages.

const apiKey = process.env.ANTHROPIC_API_KEY?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "");
const client = new Anthropic(apiKey ? { apiKey } : {});

/** Pages opened per search. Each one costs tokens, so keep it small. */
const MAX_FETCHES = Number(process.env.OTHER_SITES_MAX_FETCHES || 15);

const SYSTEM = `You find items FOR SALE RIGHT NOW on resale sites, for a deal-finding app.

Steps:
1. Use web_search to find individual listing pages for the query on the allowed sites. Only individual item pages count (for example depop.com/products/..., poshmark.com/listing/..., mercari.com/us/item/..., grailed.com/listings/..., etsy.com/listing/..., facebook.com/marketplace/item/...). Skip search pages, shop pages, closets and articles.
   Search each site separately (e.g. "fur coat site:depop.com") and try a second wording if a site gives few item pages. Aim for at least 3 candidates per site.
2. OPEN each candidate with web_fetch, spread across the sites. You must open a page before you report it.
3. From each opened page, set status:
   - "for_sale": the page clearly shows it available to buy (buy/add to bag/make offer button, no sold marker).
   - "sold": the page says sold, sold out, no longer available, reserved, pending, or removed.
   - "unclear": the page didn't load properly, needed a login, or you can't tell.
   Report EVERY page you opened, whatever its status.
4. In more_candidates, list other individual listing URLs from your search results that you did NOT open (up to 20). FlipSeak checks those itself.

Rules:
- Price = the current asking price shown on the opened page, in USD, number only. Not a "was" price.
- shipping = shipping cost if the page shows it (0 for free), else null.
- image_url = the main product photo URL if it appears in the page, else null. Never invent one.
- Never report a URL you did not open. Never guess a price.
- Finish with ONLY a JSON object, no other text:
{"listings":[{"url":"...","title":"...","price":0,"shipping":null,"condition":null,"image_url":null,"location":null,"status":"for_sale"}],"more_candidates":["..."]}`;

const OutSchema = z.object({
  listings: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      price: z.number().nullable().optional(),
      shipping: z.number().nullable().optional(),
      condition: z.string().nullable().optional(),
      image_url: z.string().nullable().optional(),
      location: z.string().nullable().optional(),
      status: z.enum(["for_sale", "sold", "unclear"]).catch("unclear"),
    }),
  ),
  more_candidates: z.array(z.string()).optional().catch([]),
});

export interface OtherStats {
  opened: number; // listing pages FlipSeak opened
  for_sale: number; // confirmed for sale and shown
  sold: number; // dropped: sold, pending or removed
  unclear: number; // dropped: didn't load, needed a login, or couldn't tell
}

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
    if (!site || !sites.includes(site) || !checked || r.status !== "for_sale" || seen.has(key)) continue;
    if (typeof r.price !== "number" || !Number.isFinite(r.price) || r.price <= 0) continue;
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

/** What happened to every page that was opened, for the "checked N pages" line. */
export function otherStats(raw: z.infer<typeof OutSchema>["listings"], opened: Map<string, string>, shown: number): OtherStats {
  const seen = new Set<string>();
  let sold = 0;
  for (const r of raw) {
    const key = listingUrlKey(r.url);
    if (!opened.has(key) || seen.has(key)) continue;
    seen.add(key);
    if (r.status === "sold") sold++;
  }
  const openedCount = Math.max(opened.size, seen.size);
  return { opened: openedCount, for_sale: shown, sold, unclear: Math.max(0, openedCount - shown - sold) };
}

/** Every URL that appeared in web search results (so we only check real search hits). */
export function searchResultUrls(blocks: Anthropic.ContentBlock[]): Set<string> {
  const urls = new Set<string>();
  for (const b of blocks) {
    if (b.type !== "web_search_tool_result" || !Array.isArray(b.content)) continue;
    for (const r of b.content) if (r.type === "web_search_result" && r.url) urls.add(listingUrlKey(r.url));
  }
  return urls;
}

/** Listings to double-check ourselves: opened-but-unclear ones and unopened search hits. */
export function secondCheckCandidates(
  parsed: z.infer<typeof OutSchema>,
  opened: Map<string, string>,
  searchHits: Set<string>,
  sites: SearchSiteId[],
  alreadyShown: Set<string>,
  limit = 20,
): { url: string; title: string | null }[] {
  const out: { url: string; title: string | null }[] = [];
  const seen = new Set(alreadyShown);
  const consider = (url: string, title: string | null) => {
    const key = listingUrlKey(url);
    const site = siteForListingUrl(url);
    if (!site || !sites.includes(site) || site === "marketplace" || seen.has(key)) return;
    // Must be a real search hit or a page Claude opened; never a made-up link.
    if (!searchHits.has(key) && !opened.has(key)) return;
    seen.add(key);
    out.push({ url, title });
  };
  for (const r of parsed.listings) {
    if (r.status === "sold") seen.add(listingUrlKey(r.url));
    else if (r.status === "unclear") consider(r.url, r.title);
  }
  for (const u of parsed.more_candidates ?? []) consider(u, null);
  return out.slice(0, limit);
}

// Short cache so a repeat search (or a page refresh) doesn't pay again. Kept
// short on purpose: listings sell.
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; listings: OtherListing[]; stats: OtherStats }>();

export async function searchOtherSites(opts: {
  q: string;
  sites: SearchSiteId[];
  maxPrice?: number;
  condition?: "any" | "used" | "new";
  exclude?: string[]; // listing URLs already shown ("More results")
}): Promise<{ listings: OtherListing[]; stats: OtherStats; cost_usd: number; cached: boolean }> {
  const sites = SEARCH_SITES.filter((s) => opts.sites.includes(s.id));
  const none: OtherStats = { opened: 0, for_sale: 0, sold: 0, unclear: 0 };
  if (sites.length === 0) return { listings: [], stats: none, cost_usd: 0, cached: false };
  const excluded = new Set((opts.exclude ?? []).map(listingUrlKey));
  const cacheKey = JSON.stringify([opts.q.toLowerCase(), sites.map((s) => s.id).sort(), opts.maxPrice, opts.condition, [...excluded].sort()]);
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return { listings: hit.listings, stats: hit.stats, cost_usd: 0, cached: true };

  const domains = sites.map((s) => s.domain);
  const tools: Anthropic.ToolUnion[] = [
    { type: "web_search_20260318", name: "web_search", max_uses: Math.min(sites.length * 2, 10), allowed_domains: domains },
    // use_cache: false so "still for sale" is read from the live page, not a cached copy.
    { type: "web_fetch_20260318", name: "web_fetch", max_uses: MAX_FETCHES, allowed_domains: domains, max_content_tokens: 3000, use_cache: false },
  ];
  const ask = [
    `Query: ${opts.q}`,
    `Sites: ${sites.map((s) => s.name).join(", ")}`,
    opts.maxPrice ? `Max price: $${opts.maxPrice}` : null,
    opts.condition && opts.condition !== "any" ? `Condition: ${opts.condition}` : null,
    `Open up to ${MAX_FETCHES} listing pages.`,
    excluded.size
      ? `These were already shown, so skip them and find DIFFERENT listings (try other wordings, e.g. specific models, "vintage", sizes):\n${(opts.exclude ?? []).slice(0, 60).join("\n")}`
      : null,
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
  if (!response || response.stop_reason === "refusal") return { listings: [], stats: none, cost_usd: cost, cached: false };

  const finalText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const parsed = OutSchema.safeParse(extractJson(finalText));
  const opened = fetchedPages(blocks);
  const data = parsed.success ? parsed.data : { listings: [], more_candidates: [] };
  const raw = data.listings;
  const listings = keepConfirmed(raw, opened, opts.sites, opts.maxPrice).filter((l) => !excluded.has(listingUrlKey(l.url)));
  const stats = otherStats(raw, opened, listings.length);

  // Second check: pages Claude couldn't read, plus search hits it didn't open.
  // FlipSeak reads the site's own "in stock / sold out" product data directly.
  const candidates = secondCheckCandidates(data, opened, searchResultUrls(blocks), opts.sites, new Set([...excluded, ...listings.map((l) => listingUrlKey(l.url))]));
  const checks = await Promise.all(candidates.map(async (c) => ({ c, facts: await checkListingPage(c.url) })));
  const wasUnclear = new Set(raw.filter((r) => r.status === "unclear").map((r) => listingUrlKey(r.url)));
  for (const { c, facts } of checks) {
    const key = listingUrlKey(c.url);
    const isNew = !wasUnclear.has(key);
    if (isNew) stats.opened++;
    if (!facts || facts.availability === "unknown") {
      if (isNew) stats.unclear++;
      continue;
    }
    if (facts.availability === "sold") {
      stats.sold++;
      if (!isNew) stats.unclear--;
      continue;
    }
    if (facts.price === null || (opts.maxPrice && facts.price > opts.maxPrice)) {
      if (isNew) stats.unclear++;
      continue;
    }
    const site = siteForListingUrl(c.url)!;
    listings.push({
      id: `${site}:${key}`,
      source: site,
      title: (facts.title || c.title || "Listing").slice(0, 200),
      price: Math.round(facts.price * 100) / 100,
      shipping: null,
      total: Math.round(facts.price * 100) / 100,
      image: facts.image,
      url: c.url,
      condition: null,
      format: "buy_it_now",
      bids: null,
      ends_at: null,
      location: null,
      seller_feedback_pct: null,
      checked_at: new Date().toISOString(),
    });
    stats.for_sale++;
    if (!isNew) stats.unclear--;
  }
  cache.set(cacheKey, { at: Date.now(), listings, stats });
  return { listings, stats, cost_usd: cost, cached: false };
}
