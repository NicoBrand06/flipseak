// Shared types for FlipSeak. Keep this file free of runtime imports so it can be
// used from both server routes and client components.

export const CATEGORIES = ["club", "putter", "iron_set", "full_set", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  club: "Single club (driver, wood, hybrid, iron, wedge)",
  putter: "Putter",
  iron_set: "Iron set",
  full_set: "Full set / bag",
  other: "Other golf item",
};

/** One item identified in a listing. A bundle listing has several. */
export interface Item {
  id: string;
  label: string; // short human name, e.g. "TaylorMade Stealth 2 Driver 10.5°"
  category: Category;
  brand: string | null;
  model: string | null;
  year: string | null;
  club_type: string | null; // driver, 3-wood, 7-iron, 4-PW set, putter...
  loft: string | null;
  shaft: string | null;
  flex: string | null;
  handedness: string | null; // right / left
  condition: string | null;
  /** Fields the model was not sure about. Shown as warnings, never silently guessed. */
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
  shipping: Record<Category, number>; // shipping cost you pay, per item, $
  minProfit: number; // $ net profit required
  minDiscountPct: number; // buy price must be at least this % under estimated resale
  minOfferPct: number; // lowest offer worth sending, % of asking
}

export type Verdict = "BUY" | "NEGOTIATE" | "PASS" | "NEED_COMPS";
