// Flip Log types and pure metric functions (no I/O, unit tested).
import type { Comp, Item } from "./types";

export const STATUSES = ["watching", "bought", "listed", "sold", "passed"] as const;
export type FlipStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<FlipStatus, string> = {
  watching: "Watching",
  bought: "Bought",
  listed: "Listed",
  sold: "Sold",
  passed: "Passed",
};

export interface Flip {
  id: string;
  created_at: string;
  status: FlipStatus;
  label: string;
  item_type: string | null;
  // Snapshot of the deal check
  items: Item[];
  comps: Record<string, Comp[]>;
  asking_price: number | null;
  verdict: string | null;
  est_resale: number | null; // total median resale at check time
  est_net_proceeds: number | null;
  max_buy: number | null;
  // Lifecycle
  buy_price: number | null;
  bought_at: string | null; // YYYY-MM-DD
  listed_price: number | null;
  listed_at: string | null;
  sale_price: number | null;
  sale_fees: number | null;
  sale_shipping: number | null;
  sold_at: string | null;
  notes: string | null;
}

/** Fields the user may edit after saving. */
export const EDITABLE_FIELDS = [
  "status", "label", "buy_price", "bought_at", "listed_price", "listed_at",
  "sale_price", "sale_fees", "sale_shipping", "sold_at", "notes",
] as const;

const num = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/** Actual net profit on a sold flip, or null if data is missing. */
export function actualProfit(f: Flip): number | null {
  if (f.status !== "sold" || !num(f.sale_price) || !num(f.buy_price)) return null;
  return Math.round((f.sale_price - (f.sale_fees ?? 0) - (f.sale_shipping ?? 0) - f.buy_price) * 100) / 100;
}

export function daysBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const d = (Date.parse(b) - Date.parse(a)) / 86_400_000;
  return Number.isFinite(d) && d >= 0 ? Math.round(d) : null;
}

/** Signed estimate error: +0.10 means the item sold 10% ABOVE the estimate. */
export function estimateError(f: Flip): number | null {
  if (f.status !== "sold" || !num(f.sale_price) || !num(f.est_resale) || f.est_resale <= 0) return null;
  return (f.sale_price - f.est_resale) / f.est_resale;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export interface Dashboard {
  counts: Record<FlipStatus, number>;
  soldCount: number;
  totalProfit: number;
  avgRoiPct: number | null;
  avgDaysToSell: number | null;
  /** Key metric: mean of (1 − |error|), as a %. 100% = perfect estimates. */
  accuracyPct: number | null;
  medianAbsErrorPct: number | null;
  within15Pct: number | null; // % of sold flips whose price landed within ±15% of the estimate
  /** Average signed error: positive = estimates are too LOW (you sell for more). */
  biasPct: number | null;
  accuracySample: number;
  capitalTiedUp: number; // buy price of items bought or listed but not yet sold
}

export function dashboard(flips: Flip[]): Dashboard {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<FlipStatus, number>;
  for (const f of flips) counts[f.status]++;

  const sold = flips.filter((f) => f.status === "sold");
  const profits = sold.map(actualProfit).filter(num);
  const rois = sold
    .map((f) => {
      const p = actualProfit(f);
      return p !== null && num(f.buy_price) && f.buy_price > 0 ? (p / f.buy_price) * 100 : null;
    })
    .filter(num);
  const days = sold.map((f) => daysBetween(f.bought_at, f.sold_at)).filter(num);
  const errors = sold.map(estimateError).filter(num);
  const absErr = errors.map(Math.abs);

  return {
    counts,
    soldCount: sold.length,
    totalProfit: Math.round(profits.reduce((a, b) => a + b, 0) * 100) / 100,
    avgRoiPct: mean(rois),
    avgDaysToSell: mean(days),
    accuracyPct: absErr.length ? Math.max(0, (1 - mean(absErr)!) * 100) : null,
    medianAbsErrorPct: absErr.length ? median(absErr)! * 100 : null,
    within15Pct: absErr.length ? (absErr.filter((e) => e <= 0.15).length / absErr.length) * 100 : null,
    biasPct: errors.length ? mean(errors)! * 100 : null,
    accuracySample: errors.length,
    capitalTiedUp: flips
      .filter((f) => (f.status === "bought" || f.status === "listed") && num(f.buy_price))
      .reduce((a, f) => a + (f.buy_price as number), 0),
  };
}

// ---------- CSV ----------
const CSV_COLUMNS: [string, (f: Flip) => unknown][] = [
  ["id", (f) => f.id],
  ["created_at", (f) => f.created_at],
  ["status", (f) => f.status],
  ["item", (f) => f.label],
  ["item_type", (f) => f.item_type],
  ["items_in_listing", (f) => f.items.length],
  ["asking_price", (f) => f.asking_price],
  ["verdict", (f) => f.verdict],
  ["est_resale", (f) => f.est_resale],
  ["est_net_proceeds", (f) => f.est_net_proceeds],
  ["max_buy", (f) => f.max_buy],
  ["buy_price", (f) => f.buy_price],
  ["bought_at", (f) => f.bought_at],
  ["listed_price", (f) => f.listed_price],
  ["listed_at", (f) => f.listed_at],
  ["sale_price", (f) => f.sale_price],
  ["sale_fees", (f) => f.sale_fees],
  ["sale_shipping", (f) => f.sale_shipping],
  ["sold_at", (f) => f.sold_at],
  ["net_profit", (f) => actualProfit(f)],
  ["days_to_sell", (f) => daysBetween(f.bought_at, f.sold_at)],
  ["estimate_error_pct", (f) => {
    const e = estimateError(f);
    return e === null ? null : Math.round(e * 1000) / 10;
  }],
  ["notes", (f) => f.notes],
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Stop spreadsheet formula injection from pasted listing text.
  if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(flips: Flip[]): string {
  const header = CSV_COLUMNS.map(([h]) => h).join(",");
  const rows = flips.map((f) => CSV_COLUMNS.map(([, get]) => csvCell(get(f))).join(","));
  return [header, ...rows].join("\r\n") + "\r\n";
}
