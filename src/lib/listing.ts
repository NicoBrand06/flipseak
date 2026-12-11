// Listing Generator: pure helpers (no I/O, unit tested).
import { median } from "./calc";
import type { Comp } from "./types";

export const TITLE_MAX = 80; // eBay title limit

export interface Listing {
  title: string;
  description: string;
  condition: string;
  specifics: { name: string; value: string }[];
}

export interface PriceSuggestion {
  listPrice: number; // what to list at (leaves room for offers)
  acceptAtLeast: number; // lowest offer worth taking (the sold median)
  basedOn: number; // number of comps used
}

/**
 * List a little above the sold median so buyers can send offers and you still
 * land near the median. Ends in .99 because that's how most eBay prices look.
 */
export function suggestPrice(comps: Comp[], bufferPct = 10): PriceSuggestion | null {
  const included = comps.filter((c) => c.included);
  const m = median(included.map((c) => c.price));
  if (m === null) return null;
  const raw = m * (1 + bufferPct / 100);
  const listPrice = raw < 20 ? Math.ceil(raw) - 0.01 : Math.ceil(raw / 5) * 5 - 0.01;
  return {
    listPrice: Math.max(0.99, Math.round(listPrice * 100) / 100),
    acceptAtLeast: Math.round(m),
    basedOn: included.length,
  };
}

/** Clean up a title and cut it to 80 characters at a word boundary. */
export function fitTitle(title: string, max = TITLE_MAX): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : t.slice(0, max)).replace(/[\s,/|-]+$/, "");
}

/** Everything in one block, ready to paste. */
export function listingAsText(l: Listing, price: number | null): string {
  return [
    l.title,
    price !== null ? `Price: $${price.toFixed(2)}` : null,
    `Condition: ${l.condition}`,
    "",
    l.specifics.map((s) => `${s.name}: ${s.value}`).join("\n"),
    "",
    l.description,
  ]
    .filter((x) => x !== null)
    .join("\n")
    .trim();
}
