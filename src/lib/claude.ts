import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORIES, type Comp, type Item } from "./types";

// The API key is read from the ANTHROPIC_API_KEY environment variable by the SDK.
// It is never in code and never sent to the browser.
const client = new Anthropic();

/** Cheap, fast model by default. Override with CLAUDE_MODEL if comps look weak. */
export const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";
/** Upper bound on web searches per comp lookup (each search is billed). */
const MAX_SEARCHES = Number(process.env.MAX_SEARCHES_PER_ITEM || 4);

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
  is_bundle: z.boolean(),
  listing_summary: z.string(),
  warnings: z.array(z.string()),
  items: z.array(
    z.object({
      label: z.string(),
      category: z.enum(CATEGORIES),
      brand: z.string().nullable(),
      model: z.string().nullable(),
      year: z.string().nullable(),
      club_type: z.string().nullable(),
      loft: z.string().nullable(),
      shaft: z.string().nullable(),
      flex: z.string().nullable(),
      handedness: z.string().nullable(),
      condition: z.string().nullable(),
      uncertain_fields: z.array(z.string()),
      notes: z.string().nullable(),
      search_query: z.string(),
    }),
  ),
});
export type IdentifyResult = Omit<z.infer<typeof IdentifySchema>, "items"> & { items: Item[] };

const IDENTIFY_SYSTEM = `You identify used golf equipment from Facebook Marketplace listings (screenshots and/or pasted text) so a reseller can price it.

Rules:
- List EVERY separate sellable item. A bundle ("driver + 3 wood + putter", "full set") becomes one item per piece that would normally sell on its own. An iron set (e.g. 5-PW) is ONE item with category "iron_set". A complete bag set with mixed clubs sold as a unit can be "full_set" only if splitting it is unrealistic; otherwise split it.
- Category: "club" for any single club (driver, wood, hybrid, single iron, wedge), "putter", "iron_set", "full_set", or "other" (bags, rangefinders, etc.).
- Fill brand, model, year, club_type, loft, shaft (brand/model), flex, handedness, and visible condition ONLY from what you can actually see or read. Use null when unknown.
- Never guess. If a value is an inference (e.g. year from cosmetics, flex from shaft color, handedness from photo angle), still fill it but add the field name to uncertain_fields. Fields that are null are NOT listed in uncertain_fields.
- condition: short, e.g. "good - light sky marks on crown, face grooves fine". Note headcover included if visible.
- label: short name a reseller would say, e.g. "TaylorMade Stealth 2 Driver 10.5° Stiff RH".
- search_query: what to type into eBay to find sold comps for THIS exact item: brand, model, club type, key spec (loft or set makeup), flex, handedness. No condition words. Example: "TaylorMade Stealth 2 driver 10.5 stiff right hand".
- warnings: anything the buyer should check in person (possible counterfeit, cracked face, missing head, mismatched set, left-handed, etc.).
- Ignore the asking price; another step handles pricing.`;

export interface ImageInput {
  media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  data: string; // base64, no data: prefix
}

export async function identifyItems(images: ImageInput[], text: string): Promise<IdentifyResult> {
  const content: Anthropic.ContentBlockParam[] = [
    ...images.map(
      (img): Anthropic.ImageBlockParam => ({
        type: "image",
        source: { type: "base64", media_type: img.media_type, data: img.data },
      }),
    ),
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

const COMPS_SYSTEM = `You find recent SOLD prices for used golf equipment so a reseller can estimate resale value.

Rules:
- Only use SOLD / completed sales: eBay sold or completed listings, SidelineSwap sold items, 2nd Swing / GlobalGolf used price history if it states a sale. NEVER use active asking prices, "buy it now" prices of unsold listings, or new retail prices.
- Prefer sales from the last 90 days. If you find fewer than 3 of those, widen to the last 12 months rather than returning nothing. Rare or premium models (L.A.B. Golf, Scotty Cameron limited runs, etc.) sell less often, so older sales are expected.
- Match the item as exactly as you can: same model, club type, and loft/set makeup. Mark match:
  - "exact": same model and specs, sold in the last 90 days, used condition.
  - "close": same model but a different loft/flex/shaft/length, OR sold 90 days to 6 months ago.
  - "loose": similar variant or model year, OR sold new/unused when the item being priced is used, OR sold more than 6 months ago.
- Prefer returning an older or new-condition sale marked "close"/"loose" over returning nothing. The user decides what to include.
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

export async function findSoldComps(item: Item): Promise<{ comps: Comp[]; notes: string | null; searches: number }> {
  const describe = [
    `Item: ${item.label}`,
    `Search query: ${item.search_query}`,
    item.brand && `Brand: ${item.brand}`,
    item.model && `Model: ${item.model}`,
    item.year && `Year: ${item.year}`,
    item.club_type && `Type: ${item.club_type}`,
    item.loft && `Loft: ${item.loft}`,
    item.shaft && `Shaft: ${item.shaft}`,
    item.flex && `Flex: ${item.flex}`,
    item.handedness && `Handedness: ${item.handedness}`,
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

  return { comps, notes: parsed.data.notes ?? null, searches };
}
