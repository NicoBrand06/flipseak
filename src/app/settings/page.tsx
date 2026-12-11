"use client";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, useSettings } from "@/lib/settings";
import { SIZES, SIZE_LABELS, type Settings } from "@/lib/types";

function NumberField(props: { label: string; hint?: string; value: number; step?: number; prefix?: string; suffix?: string; onChange: (n: number) => void }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-stone-700">{props.label}</span>
      <div className="mt-1 flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 focus-within:border-emerald-500">
        {props.prefix && <span className="text-stone-500">{props.prefix}</span>}
        <input
          type="number"
          inputMode="decimal"
          step={props.step ?? 1}
          value={Number.isFinite(props.value) ? props.value : ""}
          onChange={(e) => props.onChange(parseFloat(e.target.value))}
          className="w-full bg-transparent outline-none"
        />
        {props.suffix && <span className="text-stone-500">{props.suffix}</span>}
      </div>
      {props.hint && <span className="mt-1 block text-xs text-stone-500">{props.hint}</span>}
    </label>
  );
}

export default function SettingsPage() {
  const [stored, store] = useSettings();
  // Local draft so typing doesn't save until you press Save.
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  const s = draft ?? stored;
  const [spent, setSpent] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/spend")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSpent(d.spent_today))
      .catch(() => {});
  }, []);

  const update = (patch: Partial<Settings>) => {
    setDraft({ ...s, ...patch });
    setSaved(false);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Deal rules</h2>
        <NumberField label="Minimum net profit" prefix="$" value={s.minProfit} onChange={(n) => update({ minProfit: n })} />
        <NumberField
          label="Buy at least this far under resale"
          suffix="% under"
          hint="Compared with the estimated resale price (median of sold comps). 35% under covers eBay fees and shipping with some room for profit; the $ minimum protects you on cheap items."
          value={s.minDiscountPct}
          onChange={(n) => update({ minDiscountPct: n })}
        />
        <NumberField
          label="Lowest offer worth sending"
          suffix="% of asking"
          hint="If you'd have to offer less than this, the verdict is PASS instead of NEGOTIATE."
          value={s.minOfferPct}
          onChange={(n) => update({ minOfferPct: n })}
        />
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Buying for me</h2>
        <NumberField
          label="Call it a great price when it's at least"
          suffix="% under usual used price"
          value={s.personalMinDiscountPct}
          onChange={(n) => update({ personalMinDiscountPct: n })}
        />
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Automatic deal finding (Muse)</h2>
        <p className="text-xs text-stone-500">
          Listings sent in by Muse get a cheap quick scan. Only ones that look far enough under resale get a full check with sold comps.
        </p>
        {spent !== null && (
          <p className="rounded-lg bg-stone-50 p-2 text-sm">
            Spent today: <b>${spent.toFixed(2)}</b> of ${s.dailyBudget.toFixed(2)}
          </p>
        )}
        <NumberField label="Daily spending cap" prefix="$" step={0.25} value={s.dailyBudget} onChange={(n) => update({ dailyBudget: n })} />
        <NumberField
          label="Full check only if the quick scan looks at least"
          suffix="% under resale"
          value={s.scanMinDiscountPct}
          onChange={(n) => update({ scanMinDiscountPct: n })}
        />
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">eBay fees</h2>
        <p className="text-xs text-amber-700">
          These are placeholders. eBay fees change and differ by category (e.g. sneakers and trading cards have their own rates), so check eBay&apos;s current fee page for what you sell most.
        </p>
        <NumberField label="Selling fee" suffix="% of sale" step={0.1} value={s.feePct} onChange={(n) => update({ feePct: n })} />
        <NumberField label="Flat fee per sale" prefix="$" step={0.01} value={s.flatFee} onChange={(n) => update({ flatFee: n })} />
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Shipping you pay, per item, by box size</h2>
        {SIZES.map((c) => (
          <NumberField
            key={c}
            label={SIZE_LABELS[c]}
            prefix="$"
            value={s.shipping[c]}
            onChange={(n) => update({ shipping: { ...s.shipping, [c]: n } })}
          />
        ))}
      </section>

      <div className="flex gap-3">
        <button
          onClick={() => {
            store(s);
            setDraft(null);
            setSaved(true);
          }}
          className="flex-1 rounded-lg bg-emerald-600 py-3 font-semibold text-white"
        >
          {saved ? "Saved ✓" : "Save settings"}
        </button>
        <button onClick={() => update(DEFAULT_SETTINGS)} className="rounded-lg border border-stone-300 px-4 py-3 text-stone-700">
          Reset
        </button>
      </div>
    </div>
  );
}
