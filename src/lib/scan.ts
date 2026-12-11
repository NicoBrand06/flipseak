// Automatic deal finding: pure rules for the cheap-first funnel (unit tested).
//
//   Muse finds listings -> quick scan (no web search, < $0.001 each)
//   -> full check (sold comps, ~$0.03-0.08) only for strong candidates
//   -> BUY / NEGOTIATE results saved to the Flip Log as "Watching".

export interface IncomingListing {
  title: string;
  price: number | null;
  description?: string | null;
  url?: string | null;
  image_url?: string | null;
  location?: string | null;
}

export interface QuickEstimate {
  index: number;
  label: string;
  est_resale: number | null; // typical used sold price, whole listing
  confidence: "low" | "medium" | "high";
  reason: string;
}

/** Worst-case cost reserved before each step, so one call can't blow the cap. */
export const RESERVE = { quickScan: 0.003, fullCheck: 0.1 };
/** Most full checks one request will run (keeps requests short). */
export const MAX_FULL_CHECKS_PER_CALL = 3;

/** Stable key so the same listing is never paid for twice. */
export function listingKey(l: IncomingListing): string {
  if (l.url) {
    const m = l.url.match(/marketplace\/item\/(\d+)/);
    if (m) return `fb:${m[1]}`;
    return `url:${l.url.replace(/^https?:\/\/(www\.|m\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "")}`;
  }
  return `t:${l.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${l.price ?? ""}`;
}

/** % the asking price sits under the quick resale estimate (negative = over). */
export function quickDiscountPct(price: number, estResale: number): number {
  return estResale > 0 ? Math.round((1 - price / estResale) * 100) : -100;
}

/**
 * Does a quick estimate earn a full check? The bar is higher than the buy rule
 * because quick estimates (no sold comps) can be off. Low-confidence estimates
 * need an extra 10 points.
 */
export function worthFullCheck(price: number | null, q: QuickEstimate, minDiscountPct: number): boolean {
  if (price === null || price <= 0 || q.est_resale === null || q.est_resale <= 0) return false;
  const bar = minDiscountPct + (q.confidence === "low" ? 10 : 0);
  return quickDiscountPct(price, q.est_resale) >= bar;
}

/** Can we afford a step that may cost up to `reserve`? */
export function canSpend(spentToday: number, reserve: number, dailyBudget: number): boolean {
  return spentToday + reserve <= dailyBudget + 1e-9;
}

/** Day bucket for the budget, in Nico's time zone (resets at local midnight). */
export function budgetDay(now = new Date(), tz = process.env.BUDGET_TIMEZONE || "America/Los_Angeles"): string {
  return now.toLocaleDateString("en-CA", { timeZone: tz });
}
