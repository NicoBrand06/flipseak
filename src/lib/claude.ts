import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { usageCost } from "./cost";
import type { IncomingListing, QuickEstimate } from "./scan";
import { SIZES, type Comp, type Item } from "./types";

// The API key is read from the ANTHROPIC_API_KEY environment variable by the SDK.
// It is never in code and never sent to the browser.
// Tolerate stray spaces or quotes (TextEdit's smart quotes too) around the key.
const apiKey = process.env.ANTHROPIC_API_KEY?.trim().replace(/^["'\u201c\u201d\u2018\u2019]+|["'\u201c\u201d\u2018\u2019]+$/g, "");
const client = new Anthropic(apiKey ? { apiKey } : {});

/** Cheap, fast model by default. Override with CLAUDE_MODEL if comps look weak. */
export const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";
/** Upper bound on web searches per comp lookup (each search is billed). */
const MAX_SEARCHES = Number(process.env.MAX_SEARCHES_PER_ITEM || 5);

export class ClaudeError extends Error {}

/** Turn SDK errors into messages that tell the user what to fix. */
export function friendlyError(err: unknown, action: string): { message: string; status: number } {
  if (err instanceof ClaudeError) return { message: err.message, status: 502 };
  if (!process.env.ANTHROPIC_API_KEY || (err instanceof Error && /resolve authentication method/i.test(err.message)))
    return {
      message: "API key not found. Put ANTHROPIC_API_KEY=sk-ant-... in .env.local (or Vercel env vars) and restart the server.",
      status: 500,
    };
  if (err instanceof Anthropic.AuthenticationError)
    return { message: "Anthropic API key is missing or wrong. Check ANTHROPIC_API_KEY.", status: 500 };
  if (err instanceof Anthropic.RateLimitError) return { message: "Too many requests to Claude. Wait a minute and retry.", status: 429 };
  if (err instanceof Anthropic.APIError && err.status === 402)
    return { message: "Your Anthropic account is out of credits.", status: 402 };
  console.error(err);
  return { message: `${action} failed: ${err instanceof Error ? err.message : "unknown error"}`, status: 500 };
}

// ---------- 1. Identify items from screenshots / text ----------

const IdentifySchema = z.object({
  asking_price: z.number().nullable(),
  needs_clarification: z.boolean(),
  clarify_reason: z.string().nullable(),
  is_bundle: z.boolean(),
  listing_summary: z.string(),
  warnings: z.array(z.string()),
  items: z.array(
    z.object({
      label: z.string(),
      item_type: z.string(),
      size_tier: z.enum(SIZES),
      brand: z.string().nullable(),
      model: z.string().nullable(),
      year: z.string().nullable(),
      attributes: z.array(z.object({ name: z.string(), value: z.string() })),
      condition: z.string().nullable(),
      uncertain_fields: z.array(z.string()),
      notes: z.string().nullable(),
      search_query: z.string(),
    }),
  ),
});
export type IdentifyResult = Omit<z.infer<typeof IdentifySchema>, "items"> & { items: Item[]; cost_usd: number };

const IDENTIFY_SYSTEM = `You identify used items from Facebook Marketplace listings (screenshots and/or pasted text) so a reseller can look up what they sell for. Items can be anything: clothing, sneakers, collectibles, trading cards, toys, electronics, sporting goods, tools, home goods.

Rules:
- List EVERY separate sellable item. A bundle or lot ("3 jackets", "driver + putter", "box of Pokémon cards") becomes one item per piece that would normally sell on its own. Keep something as ONE item when it normally sells as a unit (an iron set, a matching suit, a sealed booster box, a LEGO set) or when the pieces are too cheap to sell separately (a bag of mixed bulk cards: one item, describe the lot).
- item_type: plain words, e.g. "golf driver", "fleece jacket", "graded trading card", "sneakers", "video game console".
- size_tier is the shipping box: "small" (fits in a mailer bag: most clothes, cards, small accessories), "medium" (shoe box: sneakers, toys, small electronics), "large" (long or big box: a single golf club, boots, a game console with box), "xlarge" (oversized: iron set, golf bag, big appliances), "local" (too big to ship: furniture, gym equipment).
- brand, model, year: only from what you can actually see or read. Use null when unknown.
- attributes: the specs that change the price for THIS kind of item, as name/value pairs. Examples:
  - Clothing: Size, Gender/fit, Color, Material, Style code.
  - Sneakers: Size (US), Colorway, Style code (SKU).
  - Trading cards: Set, Card number, Year, Grade & grader (PSA 9), Parallel/variant.
  - Collectibles/toys: Edition, Series, Complete/in box, Year.
  - Electronics: Storage, Model number, Carrier/unlocked, Accessories included.
  - Golf clubs: Club type, Loft, Shaft, Flex, Handedness.
  Leave out attributes you cannot see. Don't add filler.
- Never guess. If a value is an inference (e.g. size from how it looks, year from style, authenticity), still fill it but add its name (the field or attribute name exactly) to uncertain_fields.
- condition: short and specific, e.g. "good, light pilling on cuffs", "NWT", "box damaged, card near mint", "light sky marks on crown".
- label: short name a reseller would say, e.g. "Patagonia Better Sweater 1/4 Zip, Men's M, Navy" or "TaylorMade Stealth 2 Driver 10.5° Stiff RH".
- search_query: what to type into eBay to find sold sales of THIS exact item: brand, model/name, and the specs that matter (size, style code, set and card number, grade, loft...). No condition words. Example: "Nike Dunk Low Panda DD1391-100 size 10".
- warnings: anything the buyer should check in person: counterfeit risk (common for sneakers, designer goods, cards), missing pieces, damage, wrong size, stolen-goods red flags.
- needs_clarification: true when the screenshot/text is too poor to price safely: blurry, cropped, too small to read, or you can't tell WHAT the main item is specifically enough to look up sales (e.g. "a driver" with no readable brand/model, "jacket" with no brand, a card with no readable name/set). Do NOT set it for minor unknown specs like size or flex; those go in uncertain_fields. When true, clarify_reason says in one or two plain sentences what you couldn't see and exactly what would fix it, e.g. "I can't read the model on the club head. Add a screenshot of the listing title or type the model." Otherwise null. Still fill in your best reading of the items.
- asking_price: the price the seller is asking now, in USD, as a number (if an old price is crossed out, use the current one). null if no price is shown. Don't judge the price; another step does that.`;

export type ImageInput =
  | {
      media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
      data: string; // base64, no data: prefix
    }
  | { url: string }; // a public image link (e.g. sent by Muse)

function imageBlock(img: ImageInput): Anthropic.ImageBlockParam {
  return "url" in img
    ? { type: "image", source: { type: "url", url: img.url } }
    : { type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } };
}

export async function identifyItems(images: ImageInput[], text: string): Promise<IdentifyResult> {
  const content: Anthropic.ContentBlockParam[] = [
    ...images.map(imageBlock),
    {
      type: "text",
      text: text.trim()
        ? `Listing text pasted by the user:\n"""\n${text.trim()}\n"""\nIdentify the item(s).`
        : "Identify the item(s) in these listing screenshots.",
    },
  ];

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    system: IDENTIFY_SYSTEM,
    output_config: { effort: "low", format: zodOutputFormat(IdentifySchema) },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") throw new ClaudeError("Claude declined to analyze this listing.");
  if (response.stop_reason === "max_tokens") throw new ClaudeError("The response was cut off. Try fewer screenshots.");
  const parsed = response.parsed_output;
  if (!parsed) throw new ClaudeError("Couldn't read the identification result. Try again.");

  return {
    ...parsed,
    items: parsed.items.map((it) => ({ ...it, id: crypto.randomUUID() })),
    cost_usd: usageCost(MODEL, response.usage),
  };
}

// ---------- 2. Find SOLD comps with web search ----------

const CompsSchema = z.object({
  comps: z.array(
    z.object({
      title: z.string(),
      price: z.number(),
      sold_date: z.string().nullable(),
      source: z.string(),
      url: z.string().nullable(),
      match: z.enum(["exact", "close", "loose"]),
    }),
  ),
  notes: z.string().nullable().optional(),
});

const COMPS_SYSTEM = `You find recent SOLD prices for used items so a reseller can estimate resale value. Items can be anything: clothing, sneakers, collectibles, cards, electronics, sporting goods, home goods.

Rules:
- Only use SOLD / completed sales. Start with eBay sold or completed listings. Good extra sources, by category: sneakers and streetwear: StockX or GOAT last-sale prices; clothing: Poshmark, Grailed or Depop sold items; vintage, fur, designer and luxury goods: Poshmark sold, Etsy sold, TheRealReal, Vestiaire Collective, 1stDibs or auction results (LiveAuctioneers, Invaluable); trading cards: 130point or PSA auction prices realized; golf: SidelineSwap sold. NEVER use active asking prices, unsold "buy it now" listings, or new retail prices.
- Prefer sales from the last 90 days. If you find fewer than 3 of those, widen to the last 12 months rather than returning nothing. Rare or premium items sell less often, so older sales are expected.
- Match the item as exactly as you can. The details that matter depend on the item: size for clothes and shoes, set/number/grade for cards, edition and completeness for collectibles, storage/model for electronics, loft/flex for golf clubs. Mark match:
  - "exact": same item and key specs, sold in the last 90 days, similar condition.
  - "close": same item with a different size/color/grade/spec, OR sold 90 days to 6 months ago.
  - "loose": a similar variant or year, OR sold new/sealed/NWT when the item being priced is used (or the reverse), OR sold more than 6 months ago.
- Prefer returning an older or different-condition sale marked "close"/"loose" over returning nothing. The user decides what to include.
- If the first search finds little, broaden step by step instead of giving up: drop minor specs (loft, flex, color, size) from the query, then search just brand + model + item type, then try "<model> sold" or "<model> price" phrasing. Older and common items (e.g. a 2005 driver, a used hoodie) have many cheap sales; they are rarely truly missing.
- eBay item pages (ebay.com/itm/...) that show the item sold or ended with a winning price count as sold comps.
- Only as a last resort, if no real sales are found, you may return used-price guides (e.g. PGA Value Guide, 2nd Swing or GlobalGolf used prices, card price guides) with source set to the site name and match "loose", and say so in notes.
- price is the item price in USD WITHOUT shipping.
- url must be a real link you saw in the search results for that sale or for the page listing those sales. Use null if you don't have one. Never invent URLs.
- Aim for 3 to 8 comps. If you truly find none, return an empty list.
- notes: at most 2 short sentences (e.g. "Few recent sales; widened to 12 months.").
- Use at most ${MAX_SEARCHES} searches.

When finished, reply with ONLY a JSON object, no prose and no code fences:
{"comps":[{"title":"...","price":123.45,"sold_date":"YYYY-MM-DD or null","source":"ebay","url":"https://... or null","match":"exact"}],"notes":"..."}`;

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new ClaudeError("Comp search returned no data.");
  return JSON.parse(text.slice(start, end + 1));
}

/** Collect every URL that appeared in the server-side tool results, to flag invented links. */
function urlsSeen(blocks: Anthropic.ContentBlock[]): Set<string> {
  const seen = new Set<string>();
  for (const b of blocks) {
    if (b.type === "text") continue;
    const raw = JSON.stringify(b);
    for (const m of raw.matchAll(/https?:\/\/[^"\\\s]+/g)) seen.add(m[0].replace(/[).,]+$/, ""));
  }
  for (const b of blocks) {
    if (b.type === "text" && b.citations) for (const c of b.citations) if ("url" in c && c.url) seen.add(c.url);
  }
  return seen;
}

function olderThanAYear(date: string | null): boolean {
  if (!date) return false;
  const t = Date.parse(date);
  return Number.isFinite(t) && Date.now() - t > 365 * 24 * 60 * 60 * 1000;
}

const normUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");

export async function findSoldComps(
  item: Item,
): Promise<{ comps: Comp[]; notes: string | null; searches: number; cost_usd: number }> {
  const describe = [
    `Item: ${item.label}`,
    `Search query: ${item.search_query}`,
    item.brand && `Brand: ${item.brand}`,
    item.model && `Model: ${item.model}`,
    item.year && `Year: ${item.year}`,
    `Type: ${item.item_type}`,
    ...item.attributes.map((a) => `${a.name}: ${a.value}`),
    item.condition && `Condition: ${item.condition}`,
  ]
    .filter(Boolean)
    .join("\n");

  const tools: Anthropic.ToolUnion[] = [{ type: "web_search_20260318", name: "web_search", max_uses: MAX_SEARCHES }];
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: `Find recent sold comps for this item.\n\n${describe}` },
  ];
  const allBlocks: Anthropic.ContentBlock[] = [];
  let searches = 0;
  let cost = 0;
  let response: Anthropic.Message | null = null;

  // Server-side web search can pause long turns; resume up to 3 times.
  for (let i = 0; i < 4; i++) {
    response = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: COMPS_SYSTEM,
      output_config: { effort: "low" },
      tools,
      messages,
    });
    allBlocks.push(...response.content);
    searches += response.usage.server_tool_use?.web_search_requests ?? 0;
    cost += usageCost(MODEL, response.usage);
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }

  if (!response) throw new ClaudeError("No response from comp search.");
  if (response.stop_reason === "refusal") throw new ClaudeError("Claude declined the comp search.");
  if (response.stop_reason === "pause_turn") throw new ClaudeError("Comp search took too long. Try again.");

  const finalText = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  const parsed = CompsSchema.safeParse(extractJson(finalText));
  if (!parsed.success) throw new ClaudeError("Comp search returned data in an unexpected shape.");

  const seen = new Set([...urlsSeen(allBlocks)].map(normUrl));
  const comps: Comp[] = parsed.data.comps
    .filter((c) => Number.isFinite(c.price) && c.price > 0)
    .map((c) => {
      const verified = !!c.url && seen.has(normUrl(c.url));
      return {
        id: crypto.randomUUID(),
        title: c.title,
        price: Math.round(c.price * 100) / 100,
        sold_date: c.sold_date,
        source: c.source.toLowerCase(),
        url: c.url,
        match: c.match,
        verified_link: verified,
        // Loose matches and sales over a year old start excluded so they don't skew
        // the median; the user can tick them.
        included: c.match !== "loose" && !olderThanAYear(c.sold_date),
      };
    });

  return { comps, notes: parsed.data.notes ?? null, searches, cost_usd: cost };
}

// ---------- 3. Write an eBay listing ----------

const ListingSchema = z.object({
  title: z.string(),
  condition: z.string(),
  specifics: z.array(z.object({ name: z.string(), value: z.string() })),
  description: z.string(),
  photo_notes: z.string().nullable(),
});
export type ListingResult = z.infer<typeof ListingSchema>;

const LISTING_SYSTEM = `You write eBay listings for a casual reseller. The item can be anything: clothing, sneakers, cards, collectibles, electronics, golf clubs, home goods.

Rules:
- title: at most 80 characters. Pack it with the words buyers search for, most important first: brand, model/name, key specs (size, style code, set and number, grade, loft, flex, storage, color), and the item type. No filler like "L@@K", "wow", "rare" unless it truly is, no emojis, no ALL CAPS words except brand styling and codes.
- condition: one short honest line, e.g. "Pre-owned, light wear on sole" or "New with tags".
- specifics: eBay item specifics as name/value pairs (Brand, Model, Size, Color, Type, Department, Style Code, Material, Year, Grade, etc. as fit the item). Only include what is known; never invent a spec. Use the given details and what you can clearly see in the photos.
- description: plain text, short and scannable: one opening sentence, then a few lines covering what it is, condition (every flaw visible in the photos or mentioned in the notes), what's included, and a closing line about shipping fast and well packed. Under 900 characters. No HTML, no markdown symbols like ** or #. No promises you can't back (no "authentic guaranteed" unless the notes say it's verified).
- Never state anything as fact that you are unsure of. If a detail is uncertain, leave it out or say "see photos".
- photo_notes: if photos were given and something important can't be confirmed from them (size tag, style code, serial, damage), say what photo to add, in one sentence. Otherwise null.`;

export async function writeListing(
  item: Item,
  images: ImageInput[],
  extraNotes: string,
): Promise<ListingResult> {
  const details = [
    `Item: ${item.label}`,
    `Type: ${item.item_type}`,
    item.brand && `Brand: ${item.brand}`,
    item.model && `Model: ${item.model}`,
    item.year && `Year: ${item.year}`,
    ...item.attributes.map((a) => `${a.name}: ${a.value}`),
    item.condition && `Condition seen in the original listing: ${item.condition}`,
    item.uncertain_fields.length > 0 && `NOT confirmed (don't state as fact unless the photos show it): ${item.uncertain_fields.join(", ")}`,
    extraNotes.trim() && `Seller's notes: ${extraNotes.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");

  const content: Anthropic.ContentBlockParam[] = [
    ...images.map(imageBlock),
    { type: "text", text: `${images.length ? "Photos of the item are above.\n\n" : ""}Write the eBay listing.\n\n${details}` },
  ];

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 2000,
    system: LISTING_SYSTEM,
    output_config: { effort: "low", format: zodOutputFormat(ListingSchema) },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") throw new ClaudeError("Claude declined to write this listing.");
  if (response.stop_reason === "max_tokens") throw new ClaudeError("The listing was cut off. Try again.");
  const parsed = response.parsed_output;
  if (!parsed) throw new ClaudeError("Couldn't read the listing result. Try again.");
  return parsed;
}

// ---------- 4. Quick scan: cheap resale estimate for many listings ----------

const QuickSchema = z.object({
  estimates: z.array(
    z.object({
      index: z.number().int(),
      label: z.string(),
      est_resale: z.number().nullable(),
      confidence: z.enum(["low", "medium", "high"]),
      reason: z.string(),
    }),
  ),
});

const QUICK_SYSTEM = `You do a fast first pass over used-item listings for a reseller who resells on eBay. For each listing, estimate what the WHOLE listing would typically sell for USED on eBay (sold prices, not asking prices), from your own knowledge. Items can be anything: clothing, sneakers, cards, collectibles, electronics, golf clubs, furniture.

- est_resale: your best realistic MEDIAN sold price in USD for the whole listing (sum the pieces of a bundle), wherever it sells best used (eBay, Poshmark, Depop, Grailed, TheRealReal, auctions). null if you can't tell what the item is.
- Know the categories that vary hugely: real fur (mink, sable, fox, chinchilla, lynx) is worth far more than faux or rabbit, and full-length mink often sells for hundreds to low thousands; designer, vintage and luxury items depend on the maker. If the title doesn't say enough to tell (e.g. "fur coat" with no fur type), set confidence "low".
- confidence: "high" only for well-known items with stable used prices; "medium" when you know the item but prices spread; "low" when the item, material, model, size or condition is unclear, or prices vary a lot.
- reason: at most 12 words, e.g. "2005 driver, common, sells $25-40 used".
- label: short item name.
- Don't inflate and don't lowball. When unsure, give your honest middle guess and mark confidence low.
- You are NOT judging the asking price; just estimate resale.`;

/** One cheap call for up to 20 listings. No web search. */
export async function quickEstimate(
  listings: IncomingListing[],
  priceBook: string,
): Promise<{ estimates: QuickEstimate[]; cost_usd: number }> {
  const header =
    (priceBook ? `Recent sold prices the reseller already found (trust these over your own memory):\n${priceBook}\n\n` : "") +
    "Estimate used resale for each listing. Where a photo follows a listing, use it to tell what the item really is (material, model, condition).";
  const describe = (l: IncomingListing, i: number) =>
    [`#${i}: ${l.title}`, l.description && `   ${l.description.slice(0, 400).replace(/\s+/g, " ")}`].filter(Boolean).join("\n");
  const build = (withImages: boolean): Anthropic.ContentBlockParam[] => {
    const blocks: Anthropic.ContentBlockParam[] = [{ type: "text", text: header }];
    listings.forEach((l, i) => {
      blocks.push({ type: "text", text: describe(l, i) });
      if (withImages && l.image_url && /^https:\/\//.test(l.image_url)) blocks.push(imageBlock({ url: l.image_url }));
    });
    return blocks;
  };
  const call = (withImages: boolean) =>
    client.messages.parse({
      model: MODEL,
      max_tokens: 3000,
      system: QUICK_SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(QuickSchema) },
      messages: [{ role: "user", content: build(withImages) }],
    });
  const hasImages = listings.some((l) => l.image_url);
  let response;
  try {
    response = await call(hasImages);
  } catch (err) {
    // A photo link that won't download fails the whole call; retry text-only.
    if (!hasImages || !(err instanceof Anthropic.BadRequestError)) throw err;
    response = await call(false);
  }
  const cost_usd = usageCost(MODEL, response.usage);
  const parsed = response.parsed_output;
  if (response.stop_reason === "refusal" || !parsed) return { estimates: [], cost_usd };
  return { estimates: parsed.estimates.filter((e) => e.index >= 0 && e.index < listings.length), cost_usd };
}
