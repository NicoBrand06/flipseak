// Shared types for FlipSeak. Keep this file free of runtime imports so it can be
// used from both server routes and client components.

/**
 * Shipping size tiers. FlipSeak works for any item, so instead of product
 * categories we group by how big the box is, which is what drives shipping cost.
 */
export const SIZES = ["small", "medium", "large", "xlarge", "local"] as const;
export type Size = (typeof SIZES)[number];

export const SIZE_LABELS: Record<Size, string> = {
  small: "Small: mailer bag (clothes, cards, small accessories)",
  medium: "Medium: shoe box (sneakers, toys, small electronics)",
  large: "Large: long or big box (golf club, boots, console)",
  xlarge: "Extra large: oversized box (iron set, golf bag, bike parts)",
  local: "Local pickup only: no shipping (furniture, big items)",
};

/** A category-specific spec, e.g. {name: "Size", value: "M"} or {name: "Loft", value: "10.5°"}. */
export interface Attribute {
  name: string;
  value: string;
}

/** One item identified in a listing. A bundle listing has several. */
export interface Item {
  id: string;
  label: string; // short name a reseller would say, e.g. "Patagonia Better Sweater 1/4 Zip, Men's M"
  item_type: string; // free text: "golf driver", "fleece jacket", "trading card", "sneakers"...
  size_tier: Size; // sets default shipping
  brand: string | null;
  model: string | null;
  year: string | null;
  /** Category-specific specs (size, color, loft, edition, grade...). */
  attributes: Attribute[];
  condition: string | null;
  /** Names of fields or attributes the model was not sure about. Never silently guessed. */
  uncertain_fields: string[];
  notes: string | null;
  /** Query used to search for sold comps. Editable by the user. */
  search_query: string;
}
export interface Comp {
  id: string;
  title: string;
  price: number; // sold price in USD, item only (no shipping)
  sold_date: string | null;
  source: string; // ebay, sidelineswap, manual...
  url: string | null;
  match: "exact" | "close" | "loose" | "manual";
  /** True when the URL appeared in the actual web search results (not invented). */
  verified_link: boolean;
  included: boolean;
}

export interface Settings {
  feePct: number; // selling fee as % of sale price
  flatFee: number; // flat fee per sale, $
  shipping: Record<Size, number>; // shipping cost you pay per item, by box size, $
  minProfit: number; // $ net profit required
  minDiscountPct: number; // buy price must be at least this % under estimated resale
  minOfferPct: number; // lowest offer worth sending, % of asking
  dailyBudget: number; // $ cap on automatic (Muse) API spend per day
  scanMinDiscountPct: number; // quick scan must look at least this % under resale to earn a full check
  personalMinDiscountPct: number; // "buying for myself" mode: a great price is at least this % under the typical used price
}

export type Verdict = "BUY" | "NEGOTIATE" | "PASS" | "NEED_COMPS";
