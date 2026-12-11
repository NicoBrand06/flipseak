// Pure deal math. No I/O, so it is easy to unit test and runs instantly in the
// browser whenever the user adds/removes a comp or edits a number.
import type { Comp, Item, Settings, Verdict } from "./types";

export function median(values: number[]): number | null {
  const v = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ItemEstimate {
  itemId: string;
  compCount: number;
  resale: number | null; // median of included comps
  fees: number;
  shipping: number;
  netProceeds: number | null; // resale - fees - shipping
}

export function estimateItem(
  item: Item,
  comps: Comp[],
  settings: Settings,
  shippingOverride?: number,
): ItemEstimate {
  const included = comps.filter((c) => c.included);
  const resale = median(included.map((c) => c.price));
  const shipping = shippingOverride ?? settings.shipping[item.category] ?? 0;
  if (resale === null) {
    return { itemId: item.id, compCount: 0, resale: null, fees: 0, shipping, netProceeds: null };
  }
  const fees = round2((resale * settings.feePct) / 100 + settings.flatFee);
  return {
    itemId: item.id,
    compCount: included.length,
    resale: round2(resale),
    fees,
    shipping,
    netProceeds: round2(resale - fees - shipping),
  };
}

export interface DealResult {
  verdict: Verdict;
  reason: string;
  askingPrice: number;
  totalResale: number;
  totalFees: number;
  totalShipping: number;
  netProceeds: number;
  netProfit: number; // at asking price
  roiPct: number; // net profit / buy price * 100
  returnMultiple: number; // net proceeds / buy price
  /** Highest price you can pay and still meet BOTH rules. */
  maxBuyPrice: number;
  /** Whether the asking price meets each of your rules. */
  meetsProfit: boolean;
  meetsMultiple: boolean;
  /** Suggested offer for NEGOTIATE (max buy price rounded down to $5). */
  targetOffer: number | null;
  lowConfidence: string[];
}

/** Highest buy price that still meets min profit AND min multiple. */
export function maxBuyPrice(netProceeds: number, s: Settings): number {
  const byProfit = netProceeds - s.minProfit;
  const byMultiple = s.minMultiple > 0 ? netProceeds / s.minMultiple : netProceeds;
  return Math.max(0, Math.floor(Math.min(byProfit, byMultiple)));
}

export function evaluateDeal(
  items: Item[],
  estimates: ItemEstimate[],
  askingPrice: number,
  s: Settings,
): DealResult {
  const lowConfidence: string[] = [];
  const priced = estimates.filter((e) => e.netProceeds !== null);
  const totalResale = round2(priced.reduce((a, e) => a + (e.resale ?? 0), 0));
  const totalFees = round2(priced.reduce((a, e) => a + e.fees, 0));
  const totalShipping = round2(priced.reduce((a, e) => a + e.shipping, 0));
  const netProceeds = round2(priced.reduce((a, e) => a + (e.netProceeds ?? 0), 0));
  const buy = Math.max(askingPrice, 0);
  const netProfit = round2(netProceeds - buy);
  const roiPct = buy > 0 ? round2((netProfit / buy) * 100) : 0;
  const returnMultiple = buy > 0 ? round2(netProceeds / buy) : 0;
  const max = maxBuyPrice(netProceeds, s);

  for (const e of estimates) {
    const item = items.find((i) => i.id === e.itemId);
    const name = item?.label ?? "item";
    if (e.compCount === 0) lowConfidence.push(`No comps for ${name}`);
    else if (e.compCount < 3) lowConfidence.push(`Only ${e.compCount} comp(s) for ${name}`);
    if (item && item.uncertain_fields.length > 0)
      lowConfidence.push(`${name}: unsure about ${item.uncertain_fields.join(", ")}`);
  }

  const base = {
    askingPrice: buy,
    totalResale,
    totalFees,
    totalShipping,
    netProceeds,
    netProfit,
    roiPct,
    returnMultiple,
    maxBuyPrice: max,
    meetsProfit: netProfit >= s.minProfit,
    meetsMultiple: returnMultiple >= s.minMultiple,
    lowConfidence,
  };

  if (priced.length === 0 || priced.length < estimates.length) {
    return {
      ...base,
      verdict: "NEED_COMPS",
      reason: "Every item needs at least one sold comp before I can give a verdict.",
      targetOffer: null,
    };
  }

  if (buy > 0 && buy <= max) {
    return {
      ...base,
      verdict: "BUY",
      reason: `At $${buy} you'd make $${netProfit.toFixed(0)} and get ${returnMultiple.toFixed(1)}× your money back. That beats your rules ($${s.minProfit} and ${s.minMultiple}×).`,
      targetOffer: null,
    };
  }

  const floor = (buy * s.minOfferPct) / 100;
  if (max > 0 && max >= floor) {
    const target = Math.max(5, Math.floor(max / 5) * 5);
    return {
      ...base,
      verdict: "NEGOTIATE",
      reason: `At $${buy} you'd only make $${netProfit.toFixed(0)}. Offer less: anything up to $${max} still meets your rules ($${s.minProfit} and ${s.minMultiple}×).`,
      targetOffer: Math.min(target, max),
    };
  }

  return {
    ...base,
    verdict: "PASS",
    reason:
      max <= 0
        ? "Even for free, this wouldn't meet your rules after fees and shipping."
        : `At $${buy} you'd ${netProfit >= 0 ? "only make $" + netProfit.toFixed(0) : "lose $" + Math.abs(netProfit).toFixed(0)}. To meet your rules ($${s.minProfit} and ${s.minMultiple}×) you'd have to pay $${max} or less, too far below asking to be worth an offer.`,
    targetOffer: null,
  };
}

/** Friendly, short offer message. Template-based on purpose: free and instant. */
export function offerMessage(items: Item[], offer: number): string {
  const what = items.length === 1 && items[0].label ? `the ${items[0].label}` : "this";
  const lot = items.length > 1 ? " for everything together" : "";
  return `Hi! Is ${what} still available? Would you take $${offer}${lot}? Cash, and I can pick up whenever works for you. Thanks!`;
}
