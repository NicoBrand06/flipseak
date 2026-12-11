"use client";
import { usd } from "@/lib/format";
import { priceScore } from "@/lib/shop";
import type { Settings } from "@/lib/types";

// "Buying for myself" result: is the asking price good compared with what this
// usually sells for used? No fees, shipping costs or profit rules.
export function PriceCard({ typical, asking, compCount, settings }: { typical: number; asking: number; compCount: number; settings: Settings }) {
  if (!typical || compCount === 0) {
    return (
      <section className="rounded-2xl bg-stone-100 p-4 text-sm text-stone-700 shadow-sm">
        No sold prices yet. Add a sold price below, or tap &ldquo;See eBay sold&rdquo;, to see if this is a good price.
      </section>
    );
  }
  const { discountPct, isDeal } = priceScore(asking, typical, settings);
  const over = discountPct < -10;
  const label = isDeal ? "GREAT PRICE" : over ? "OVERPRICED" : "FAIR PRICE";
  const tone = isDeal ? "bg-emerald-600" : over ? "bg-red-600" : "bg-amber-500";
  const great = Math.floor(typical * (1 - settings.personalMinDiscountPct / 100));
  return (
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className={`${tone} px-4 py-3 text-white`}>
        <div className="text-2xl font-black tracking-tight">{label}</div>
        <div className="text-sm opacity-90">
          {discountPct >= 0 ? `${discountPct}% under` : `${-discountPct}% over`} what it usually sells for used.
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 p-3 text-center text-sm">
        <div className="rounded-lg bg-stone-50 py-2">
          <div className="font-bold">{usd(asking)}</div>
          <div className="text-xs text-stone-500">Asking</div>
        </div>
        <div className="rounded-lg bg-stone-50 py-2">
          <div className="font-bold">{usd(typical)}</div>
          <div className="text-xs text-stone-500">Usual used price</div>
        </div>
        <div className="rounded-lg bg-stone-50 py-2">
          <div className="font-bold text-emerald-700">{usd(great)}</div>
          <div className="text-xs text-stone-500">Great price at</div>
        </div>
      </dl>
      <p className="px-4 pb-3 text-xs text-stone-500">
        &ldquo;Usual used price&rdquo; is the middle of the ticked sold prices below ({compCount}). A great price is {settings.personalMinDiscountPct}%+ under it (change in Settings).
      </p>
    </section>
  );
}
