"use client";
import Link from "next/link";
import { useState } from "react";
import type { DealResult } from "@/lib/calc";
import type { FlipStatus } from "@/lib/flips";
import type { Comp, Item } from "@/lib/types";

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

export function SaveToLog({ items, comps, result }: { items: Item[]; comps: Record<string, Comp[]>; result: DealResult }) {
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const [buyPrice, setBuyPrice] = useState("");

  async function save(status: FlipStatus, buy?: number) {
    setState("saving");
    setError(null);
    const label =
      items.length === 1 ? items[0].label : `Bundle (${items.length}): ${items.map((i) => i.label).join(" + ")}`.slice(0, 300);
    const res = await fetch("/api/flips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        label,
        item_type: items.length === 1 ? items[0].item_type : "bundle",
        items,
        comps,
        asking_price: result.askingPrice || null,
        verdict: result.verdict,
        est_resale: result.totalResale || null,
        est_net_proceeds: result.netProceeds || null,
        max_buy: result.maxBuyPrice,
        buy_price: buy ?? null,
        bought_at: buy !== undefined ? today() : null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setState("error");
      return setError(data.error || "Couldn't save.");
    }
    setSavedId(data.flip.id);
    setState("idle");
  }

  if (savedId) {
    return (
      <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
        <span>Saved to your Flip Log ✓</span>
        <Link href={`/log/${savedId}`} className="font-semibold underline">Open</Link>
      </div>
    );
  }

  return (
    <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
      <div className="text-sm font-medium">Save to Flip Log</div>
      {!buying ? (
        <div className="grid grid-cols-3 gap-2 text-sm">
          <button disabled={state === "saving"} onClick={() => save("watching")} className="rounded-lg border border-stone-300 py-2.5 font-medium">
            Watching
          </button>
          <button
            disabled={state === "saving"}
            onClick={() => {
              setBuyPrice(String(result.targetOffer ?? result.askingPrice ?? ""));
              setBuying(true);
            }}
            className="rounded-lg bg-emerald-600 py-2.5 font-semibold text-white"
          >
            I bought it
          </button>
          <button disabled={state === "saving"} onClick={() => save("passed")} className="rounded-lg border border-stone-300 py-2.5 font-medium text-stone-600">
            Passed
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <label className="flex flex-1 items-center gap-1 rounded-lg border border-stone-300 px-3">
            <span className="text-stone-500">Paid $</span>
            <input autoFocus inputMode="decimal" value={buyPrice} onChange={(e) => setBuyPrice(e.target.value.replace(/[^0-9.]/g, ""))} className="w-full py-2 outline-none" />
          </label>
          <button
            disabled={state === "saving" || !(parseFloat(buyPrice) >= 0)}
            onClick={() => save("bought", parseFloat(buyPrice))}
            className="rounded-lg bg-emerald-600 px-4 font-semibold text-white disabled:opacity-50"
          >
            Save
          </button>
          <button onClick={() => setBuying(false)} className="px-2 text-sm text-stone-500">Cancel</button>
        </div>
      )}
      <p className="text-xs text-stone-500">Saving every check, even passes, is what lets FlipSeak measure how accurate its estimates are.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
