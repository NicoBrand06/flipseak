import { describe, expect, it } from "vitest";
import { actualProfit, dashboard, daysBetween, estimateError, toCsv, type Flip } from "./flips";

const flip = (over: Partial<Flip>): Flip => ({
  id: "1", created_at: "2026-12-01T00:00:00Z", status: "watching", label: "Thing", item_type: null,
  items: [], comps: {}, asking_price: 100, verdict: "BUY", est_resale: 200, est_net_proceeds: 150, max_buy: 110,
  buy_price: null, bought_at: null, listed_price: null, listed_at: null,
  sale_price: null, sale_fees: null, sale_shipping: null, sold_at: null, notes: null, ...over,
});

const soldA = flip({ id: "a", status: "sold", buy_price: 100, bought_at: "2026-11-01", sold_at: "2026-11-11", sale_price: 220, sale_fees: 30, sale_shipping: 10, est_resale: 200 });
const soldB = flip({ id: "b", status: "sold", buy_price: 50, bought_at: "2026-11-01", sold_at: "2026-11-21", sale_price: 90, sale_fees: 12, sale_shipping: 8, est_resale: 100 });

describe("flip metrics", () => {
  it("actual profit and days", () => {
    expect(actualProfit(soldA)).toBe(80);
    expect(actualProfit(flip({ status: "bought", buy_price: 10 }))).toBeNull();
    expect(daysBetween("2026-11-01", "2026-11-11")).toBe(10);
    expect(daysBetween("2026-11-11", "2026-11-01")).toBeNull();
  });

  it("signed estimate error", () => {
    expect(estimateError(soldA)).toBeCloseTo(0.1); // sold 10% above estimate
    expect(estimateError(soldB)).toBeCloseTo(-0.1); // 10% below
  });

  it("dashboard", () => {
    const d = dashboard([soldA, soldB, flip({ status: "bought", buy_price: 40 }), flip({ status: "passed" })]);
    expect(d.soldCount).toBe(2);
    expect(d.totalProfit).toBe(100); // 80 + 20
    expect(d.avgRoiPct).toBeCloseTo(60); // (80% + 40%) / 2
    expect(d.avgDaysToSell).toBe(15);
    expect(d.accuracyPct).toBeCloseTo(90);
    expect(d.within15Pct).toBe(100);
    expect(d.biasPct).toBeCloseTo(0);
    expect(d.capitalTiedUp).toBe(40);
    expect(d.counts.passed).toBe(1);
  });

  it("empty dashboard has nulls, not NaN", () => {
    const d = dashboard([]);
    expect(d.accuracyPct).toBeNull();
    expect(d.avgRoiPct).toBeNull();
    expect(d.totalProfit).toBe(0);
  });

  it("CSV escapes and blocks formulas", () => {
    const csv = toCsv([flip({ label: 'Jacket, size "M"', notes: "=HYPERLINK(evil)" })]);
    expect(csv).toContain('"Jacket, size ""M"""');
    expect(csv).toContain("'=HYPERLINK(evil)");
    expect(csv.split("\r\n")[0]).toMatch(/^id,created_at,status,item/);
  });
});
