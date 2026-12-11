"use client";
import { useState } from "react";
import type { ItemEstimate } from "@/lib/calc";
import { usd } from "@/lib/format";
import { SIZES, SIZE_LABELS, type Comp, type Item } from "@/lib/types";

export interface CompState {
  status: "idle" | "loading" | "done" | "error";
  comps: Comp[];
  cached?: boolean;
  notes?: string | null;
  error?: string;
}

const BASE_FIELDS = ["brand", "model", "year"] as const;

/** All specs as name/value chips: base fields, then category-specific attributes, then condition. */
function specChips(item: Item): { key: string; name: string; value: string; unsure: boolean }[] {
  const unsure = new Set(item.uncertain_fields.map((f) => f.toLowerCase()));
  const chips: { key: string; name: string; value: string; unsure: boolean }[] = BASE_FIELDS.filter((f) => item[f]).map((f) => ({ key: f as string, name: f as string, value: String(item[f]), unsure: unsure.has(f) }));
  item.attributes.forEach((a, i) =>
    chips.push({ key: `attr-${i}`, name: a.name, value: a.value, unsure: unsure.has(a.name.toLowerCase()) }),
  );
  if (item.condition) chips.push({ key: "condition", name: "condition", value: item.condition, unsure: unsure.has("condition") });
  return chips;
}

export function ItemCard(props: {
  item: Item;
  comps: CompState;
  estimate: ItemEstimate;
  shippingOverride: number | undefined;
  onItemChange: (item: Item) => void;
  onCompsChange: (comps: Comp[]) => void;
  onShippingChange: (n: number | undefined) => void;
  onResearch: () => void;
  onRemove: () => void;
}) {
  const { item, comps, estimate } = props;
  const [editing, setEditing] = useState(false);
  const [manualPrice, setManualPrice] = useState("");
  const [manualUrl, setManualUrl] = useState("");

  const toggle = (id: string) => props.onCompsChange(comps.comps.map((c) => (c.id === id ? { ...c, included: !c.included } : c)));
  const remove = (id: string) => props.onCompsChange(comps.comps.filter((c) => c.id !== id));
  const addManual = () => {
    const price = parseFloat(manualPrice);
    if (!Number.isFinite(price) || price <= 0) return;
    props.onCompsChange([
      ...comps.comps,
      {
        id: crypto.randomUUID(),
        title: "Manual comp",
        price,
        sold_date: null,
        source: "manual",
        url: manualUrl.trim() || null,
        match: "manual",
        verified_link: false,
        included: true,
      },
    ]);
    setManualPrice("");
    setManualUrl("");
  };

  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold leading-tight">{item.label}</h3>
          <p className="text-xs capitalize text-stone-500">{item.item_type}</p>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold">{usd(estimate.resale)}</div>
          <div className="text-xs text-stone-500">est. resale</div>
        </div>
      </div>

      {/* Specs, with uncertain fields flagged */}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {specChips(item).map((c) => (
          <span key={c.key} className={`rounded-full px-2 py-0.5 ${c.unsure ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-700"}`}>
            {c.unsure && "? "}
            <span className="capitalize text-stone-500">{c.name}:</span> {c.value}
          </span>
        ))}
      </div>
      {item.notes && <p className="text-xs text-stone-600">{item.notes}</p>}

      <button onClick={() => setEditing(!editing)} className="text-sm font-medium text-emerald-700">
        {editing ? "Done editing" : "Wrong? Edit item"}
      </button>
      {editing && (
        <div className="space-y-2 rounded-lg bg-stone-50 p-3">
          <TextField label="Name" value={item.label} onChange={(v) => props.onItemChange({ ...item, label: v })} />
          <TextField label="eBay search" value={item.search_query} onChange={(v) => props.onItemChange({ ...item, search_query: v })} />
          <TextField label="What is it" value={item.item_type} onChange={(v) => props.onItemChange({ ...item, item_type: v })} />
          <label className="block text-sm">
            <span className="text-stone-600">Shipping box size (sets default shipping)</span>
            <select
              value={item.size_tier}
              onChange={(e) => props.onItemChange({ ...item, size_tier: e.target.value as Item["size_tier"] })}
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-2"
            >
              {SIZES.map((c) => (
                <option key={c} value={c}>{SIZE_LABELS[c]}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button onClick={props.onResearch} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-white">
              Search comps again
            </button>
            <button onClick={props.onRemove} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600">
              Remove item
            </button>
          </div>
        </div>
      )}

      {/* Comps */}
      <div>
        <div className="mb-1 flex items-center justify-between text-sm">
          <span className="font-medium">Sold comps</span>
          <span className="flex items-center gap-2">
            {comps.cached && <span className="text-xs text-stone-400">cached</span>}
            <a
              href={ebaySoldUrl(item.search_query)}
              target="_blank"
              rel="noreferrer"
              className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700"
            >
              See eBay sold ↗
            </a>
          </span>
        </div>
        <p className="mb-1 text-xs text-stone-500">
          Real sales of this item. Ticked ones set the resale estimate (the middle price). Untick any that aren&apos;t a fair match, like new-in-wrapper vs used.
        </p>
        {comps.status === "loading" && <p className="animate-pulse text-sm text-stone-500">Searching sold listings…</p>}
        {comps.status === "error" && (
          <p className="text-sm text-red-600">
            {comps.error} <button onClick={props.onResearch} className="underline">Retry</button>
          </p>
        )}
        {comps.status === "done" && comps.comps.length === 0 && (
          <p className="text-sm text-stone-500">No sold comps found. Tap &ldquo;See eBay sold&rdquo; to check yourself and add prices below, or edit the eBay search and search again.</p>
        )}
        {comps.status === "done" && comps.notes && (
          <details className="text-xs text-stone-500">
            <summary className="cursor-pointer">Search notes</summary>
            <p className="mt-1">{comps.notes}</p>
          </details>
        )}
        <ul className="divide-y divide-stone-100">
          {comps.comps.map((c) => (
            <li key={c.id} className={`flex items-start gap-2 py-2 text-sm ${c.included ? "" : "opacity-45"}`}>
              <input type="checkbox" checked={c.included} onChange={() => toggle(c.id)} className="mt-1 h-5 w-5 accent-emerald-600" />
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2">
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noreferrer" className="text-emerald-800 underline decoration-stone-300">
                      {c.title}
                    </a>
                  ) : (
                    c.title
                  )}
                </div>
                <div className="text-xs text-stone-500">
                  {c.source}
                  {c.sold_date && ` · sold ${c.sold_date}`} · {c.match}
                  {c.url && !c.verified_link && c.source !== "manual" && <span className="text-amber-700"> · link not in search results, check it</span>}
                </div>
              </div>
              <div className="font-semibold">{usd(c.price)}</div>
              <button onClick={() => remove(c.id)} aria-label="Remove comp" className="px-1 text-stone-400">✕</button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <input
            inputMode="decimal"
            placeholder="$ sold"
            value={manualPrice}
            onChange={(e) => setManualPrice(e.target.value)}
            className="w-24 rounded-lg border border-stone-300 px-2 py-1.5"
          />
          <input
            placeholder="link (optional)"
            value={manualUrl}
            onChange={(e) => setManualUrl(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-2 py-1.5"
          />
          <button onClick={addManual} className="rounded-lg bg-stone-800 px-3 text-sm font-medium text-white">
            Add
          </button>
        </div>
      </div>

      {/* Per-item costs */}
      <div className="grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-2 text-center text-xs">
        <div>
          <div className="font-semibold">{usd(estimate.fees, 2)}</div>
          <div className="text-stone-500">fees</div>
        </div>
        <label>
          <input
            inputMode="decimal"
            value={props.shippingOverride ?? estimate.shipping}
            onChange={(e) => {
              const n = parseFloat(e.target.value);
              props.onShippingChange(Number.isFinite(n) ? n : undefined);
            }}
            className="w-full rounded border border-stone-200 bg-white text-center font-semibold"
          />
          <div className="text-stone-500">shipping $</div>
        </label>
        <div>
          <div className="font-semibold">{usd(estimate.netProceeds, 2)}</div>
          <div className="text-stone-500">money back</div>
        </div>
      </div>
    </section>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm">
      <span className="text-stone-600">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-2" />
    </label>
  );
}

/** eBay's own sold-listings search. Opened by the user on their phone, not scraped. */
function ebaySoldUrl(query: string) {
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&LH_Sold=1&LH_Complete=1`;
}
