"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ListingWriter } from "@/components/ListingWriter";
import { STATUS_STYLE } from "@/components/statusStyle";
import { actualProfit, daysBetween, estimateError, STATUS_LABELS, STATUSES, type Flip, type FlipStatus } from "@/lib/flips";
import { usd } from "@/lib/format";
import { useSettings } from "@/lib/settings";

const today = () => new Date().toLocaleDateString("en-CA");
type Draft = Partial<Pick<Flip, "status" | "label" | "buy_price" | "bought_at" | "listed_price" | "listed_at" | "sale_price" | "sale_fees" | "sale_shipping" | "sold_at" | "notes">>;

export function FlipDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [settings] = useSettings();
  const [flip, setFlip] = useState<Flip | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    fetch(`/api/flips/${id}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) setError(d.error);
        else setFlip(d.flip);
      })
      .catch(() => setError("Couldn't load this flip."));
  }, [id]);

  if (error && !flip) return <p className="text-red-700">{error}</p>;
  if (!flip) return <p className="animate-pulse text-stone-500">Loading…</p>;

  const f: Flip = { ...flip, ...draft } as Flip;
  const set = (patch: Draft) => {
    setDraft((d) => ({ ...d, ...patch }));
    setSavedAt(null);
  };
  const dirty = Object.keys(draft).length > 0;

  function setStatus(status: FlipStatus) {
    const patch: Draft = { status };
    if ((status === "bought" || status === "listed" || status === "sold") && f.buy_price === null) {
      patch.buy_price = flip!.max_buy !== null && flip!.asking_price !== null ? Math.min(flip!.asking_price, flip!.max_buy) : flip!.asking_price;
      patch.bought_at = f.bought_at ?? today();
    }
    if (status === "listed" && !f.listed_at) patch.listed_at = today();
    if (status === "sold" && !f.sold_at) patch.sold_at = today();
    set(patch);
  }

  async function save() {
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/flips/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(d.error || "Couldn't save.");
    setFlip(d.flip);
    setDraft({});
    setSavedAt(Date.now());
  }

  async function remove() {
    const res = await fetch(`/api/flips/${id}`, { method: "DELETE" });
    if (res.ok) router.push("/log");
    else setError("Couldn't delete.");
  }

  const profit = actualProfit(f);
  const err = estimateError(f);
  const days = daysBetween(f.bought_at, f.sold_at);
  const suggestedFees = f.sale_price ? Math.round(((f.sale_price * settings.feePct) / 100 + settings.flatFee) * 100) / 100 : null;

  return (
    <div className="space-y-4">
      <Link href="/log" className="text-sm font-medium text-emerald-700">← Flip Log</Link>

      <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <input
          value={f.label}
          onChange={(e) => set({ label: e.target.value })}
          className="w-full text-lg font-semibold outline-none"
        />
        <div className="text-xs text-stone-500">
          Checked {new Date(flip.created_at).toLocaleDateString()} · verdict {flip.verdict ?? "—"}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center text-sm">
          <Mini label="Asking" value={usd(flip.asking_price)} />
          <Mini label="Est. resale" value={usd(flip.est_resale)} />
          <Mini label="Max to pay" value={usd(flip.max_buy)} />
        </dl>
        {flip.items.length > 1 && (
          <ul className="list-disc pl-5 text-xs text-stone-600">
            {flip.items.map((it) => <li key={it.id}>{it.label}</li>)}
          </ul>
        )}
      </section>

      {/* Status */}
      <section className="space-y-2">
        <div className="text-sm font-medium">Status</div>
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${f.status === s ? STATUS_STYLE[s] + " ring-2 ring-current" : "bg-white text-stone-500 shadow-sm"}`}
            >
              {STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      </section>

      {(f.status === "bought" || f.status === "listed" || f.status === "sold") && (
        <Group title="Bought">
          <Money label="Paid" value={f.buy_price} onChange={(v) => set({ buy_price: v })} />
          <DateField label="Date" value={f.bought_at} onChange={(v) => set({ bought_at: v })} />
        </Group>
      )}
      {(f.status === "listed" || f.status === "sold" || (f.status === "bought" && f.listed_price !== null)) && (
        <Group title="Listed">
          <Money label="List price" value={f.listed_price} onChange={(v) => set({ listed_price: v })} />
          <DateField label="Date" value={f.listed_at} onChange={(v) => set({ listed_at: v })} />
        </Group>
      )}
      {f.status === "sold" && (
        <Group title="Sold">
          <Money label="Sale price (item only)" value={f.sale_price} onChange={(v) => set({ sale_price: v })} />
          <div>
            <Money label="Fees you paid" value={f.sale_fees} onChange={(v) => set({ sale_fees: v })} />
            {suggestedFees !== null && f.sale_fees === null && (
              <button onClick={() => set({ sale_fees: suggestedFees })} className="mt-1 text-xs text-emerald-700 underline">
                Use {usd(suggestedFees, 2)} from your fee settings
              </button>
            )}
          </div>
          <Money label="Shipping you paid" value={f.sale_shipping} onChange={(v) => set({ sale_shipping: v })} />
          <DateField label="Date sold" value={f.sold_at} onChange={(v) => set({ sold_at: v })} />
        </Group>
      )}

      {f.status === "sold" && profit !== null && (
        <section className="grid grid-cols-3 gap-2 rounded-2xl bg-white p-3 text-center shadow-sm">
          <Mini label="Profit" value={usd(profit)} tone={profit >= 0 ? "good" : "bad"} />
          <Mini label="Days to sell" value={days === null ? "—" : String(days)} />
          <Mini
            label="vs estimate"
            value={err === null ? "—" : `${err >= 0 ? "+" : ""}${Math.round(err * 100)}%`}
            tone={err === null ? undefined : Math.abs(err) <= 0.15 ? "good" : "bad"}
          />
        </section>
      )}

      {(f.status === "bought" || f.status === "listed") && (
        <ListingWriter flipId={flip.id} items={flip.items} comps={flip.comps} onUseListPrice={(p) => set({ listed_price: p })} />
      )}

      <label className="block">
        <span className="text-sm font-medium">Notes</span>
        <textarea
          value={f.notes ?? ""}
          onChange={(e) => set({ notes: e.target.value || null })}
          rows={3}
          placeholder="Where you bought it, what you'd do differently…"
          className="mt-1 w-full rounded-lg border border-stone-300 p-2"
        />
      </label>

      {error && <p className="text-sm text-red-700">{error}</p>}

      <div className="sticky bottom-4 flex gap-2">
        <button
          onClick={save}
          disabled={!dirty || saving}
          className="flex-1 rounded-xl bg-emerald-600 py-3 font-semibold text-white shadow-lg disabled:bg-stone-300"
        >
          {saving ? "Saving…" : savedAt && !dirty ? "Saved ✓" : "Save changes"}
        </button>
        <button
          onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))}
          className={`rounded-xl px-4 text-sm font-medium shadow-lg ${confirmDelete ? "bg-red-600 text-white" : "bg-white text-red-600"}`}
        >
          {confirmDelete ? "Tap again to delete" : "Delete"}
        </button>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
      <div className="text-sm font-semibold">{title}</div>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </section>
  );
}

function Money({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  // Sync when the value changes from outside (e.g. "use suggested fees"), keeping
  // in-progress typing like "12." intact.
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    if (parseFloat(text) !== value) setText(value === null ? "" : String(value));
  }
  return (
    <label className="block text-sm">
      <span className="text-xs text-stone-500">{label}</span>
      <div className="flex items-center gap-1 rounded-lg border border-stone-300 px-2">
        <span className="text-stone-400">$</span>
        <input
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            const t = e.target.value.replace(/[^0-9.]/g, "");
            setText(t);
            const n = parseFloat(t);
            onChange(Number.isFinite(n) ? n : null);
          }}
          className="w-full py-2 outline-none"
        />
      </div>
    </label>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <label className="block text-sm">
      <span className="text-xs text-stone-500">{label}</span>
      <input
        type="date"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="w-full rounded-lg border border-stone-300 px-2 py-2"
      />
    </label>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg bg-stone-50 px-1 py-2">
      <div className={`font-bold ${tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-600" : ""}`}>{value}</div>
      <div className="text-xs text-stone-500">{label}</div>
    </div>
  );
}
