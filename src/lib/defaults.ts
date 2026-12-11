import type { Settings } from "./types";

/**
 * Default settings. These are PLACEHOLDERS, not current eBay rates: fees change,
 * so check eBay's current fee page and edit them on the Settings screen.
 */
export const DEFAULT_SETTINGS: Settings = {
  feePct: 13.6,
  flatFee: 0.4,
  shipping: { small: 6, medium: 12, large: 20, xlarge: 45, local: 0 },
  minProfit: 40,
  minDiscountPct: 35,
  minOfferPct: 70,
  dailyBudget: 1,
  scanMinDiscountPct: 50,
  personalMinDiscountPct: 20,
};
