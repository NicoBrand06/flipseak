// Shop page: pure helpers (unit tested).
import type { Settings } from "./types";

export interface DealScore {
  discountPct: number; // how far the total cost sits under estimated resale
  estProfit: number; // rough profit after fees and typical shipping
  isDeal: boolean; // meets BOTH of your rules
}

/**
 * Rough score from a quick estimate (no sold comps yet). Uses the medium box
 * shipping rate because the item's real box size isn't known until a full check.
 */
export function dealScore(totalCost: number, estResale: number, s: Settings): DealScore {
  const fees = (estResale * s.feePct) / 100 + s.flatFee;
  const estProfit = Math.round(estResale - fees - s.shipping.medium - totalCost);
  const discountPct = estResale > 0 ? Math.round((1 - totalCost / estResale) * 100) : -100;
  return { discountPct, estProfit, isDeal: discountPct >= s.minDiscountPct && estProfit >= s.minProfit };
}

export interface PriceScore {
  discountPct: number; // how far the total cost sits under the typical used price
  isDeal: boolean;
}

/** "Buying for myself": compare the total price with what it usually sells for used. */
export function priceScore(totalCost: number, typicalPrice: number, s: Settings): PriceScore {
  const discountPct = typicalPrice > 0 ? Math.round((1 - totalCost / typicalPrice) * 100) : -100;
  return { discountPct, isDeal: discountPct >= s.personalMinDiscountPct };
}

export const OTHER_SITES = [
  { id: "marketplace", name: "FB Marketplace", url: (q: string) => `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(q)}` },
  { id: "depop", name: "Depop", url: (q: string) => `https://www.depop.com/search/?q=${encodeURIComponent(q)}` },
  { id: "poshmark", name: "Poshmark", url: (q: string) => `https://poshmark.com/search?query=${encodeURIComponent(q)}` },
  { id: "mercari", name: "Mercari", url: (q: string) => `https://www.mercari.com/search/?keyword=${encodeURIComponent(q)}` },
  { id: "grailed", name: "Grailed", url: (q: string) => `https://www.grailed.com/shop?query=${encodeURIComponent(q)}` },
  { id: "etsy", name: "Etsy", url: (q: string) => `https://www.etsy.com/search?q=${encodeURIComponent(q)}` },
  { id: "ebay_sold", name: "eBay sold", url: (q: string) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1` },
] as const;
