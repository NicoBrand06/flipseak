"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { usd } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { dealScore, OTHER_SITES } from "@/lib/shop";

interface Listing {
  id: string;
  title: string;
  price: number;
  shipping: number | null;
  total: number;
  image: string | null;
  url: string;
  condition: string | null;
  format: "auction" | "buy_it_now";
  bids: number | null;
  ends_at: string | null;
  location: string | null;
}
interface Estimate {
  index: number;
  est_resale: number | null;
  confidence: "low" | "medium" | "high";
  reason: string;
}

// Which other sites to show search buttons for (saved on this device).
const SITES_KEY = "flipseak.shop.sites";
const DEFAULT_SITES = ["marketplace", "depop", "poshmark", "mercari"];
const listeners = new Set<() => void>();
function readSites(): string {
  return (typeof window !== "undefined" && localStorage.getItem(SITES_KEY)) || DEFAULT_SITES.join(",");
}
function writeSites(ids: string[]) {
  localStorage.setItem(SITES_KEY, ids.join(","));
  listeners.forEach((l) => l());
}
function useSites(): [string[], (ids: string[]) => void] {
  const raw = useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    readSites,
    () => DEFAULT_SITES.join(","),
  );
  return [useMemo(() => raw.split(",").filter(Boolean), [raw]), writeSites];
}

function timeLeft(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  return h >= 48 ? `${Math.floor(h / 24)}d left` : h >= 1 ? `${h}h left` : `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

export function Shop() {
  const router = useRouter();
  const [settings] = useSettings();
  const [sites, setSites] = useSites();
  const [q, setQ] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [condition, setCondition] = useState("used");
  const [format, setFormat] = useState("all");
  const [dealsOnly, setDealsOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const [searched, setSearched] = useState("");
  const [loading, setLoading] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [estimates, setEstimates] = useState<Record<number, Estimate>>({});

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    const query = q.trim();
    if (query.length < 2) return;
    setLoading(true);
    setError(null);
    setScoreError(null);
    setListings([]);
    setEstimates({});
    setSearched(query);
    const params = new URLSearchParams({ q: query, condition, format });
    if (parseFloat(maxPrice) > 0) params.set("maxPrice", String(parseFloat(maxPrice)));
    try {
      const res = await fetch(`/api/shop/search?${params}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Search failed.");
      setListings(d.listings);
      setLoading(false);
      if (d.listings.length > 0) score(d.listings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
      setLoading(false);
    }
  }

  async function score(items: Listing[]) {
    setScoring(true);
    try {
      const res = await fetch("/api/shop/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listings: items.map((l) => ({ title: l.title })) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't estimate resale.");
      setEstimates(Object.fromEntries((d.estimates as Estimate[]).map((e) => [e.index, e])));
    } catch (err) {
      setScoreError(err instanceof Error ? err.message : "Couldn't estimate resale.");
    } finally {
      setScoring(false);
    }
  }

  function checkDeal(l: Listing) {
    sessionStorage.setItem(
      "flipseak.prefill",
      JSON.stringify({
        text: [l.title, l.condition && `Condition: ${l.condition}`, l.shipping !== null && `Shipping: $${l.shipping}`, `Link: ${l.url}`]
          .filter(Boolean)
          .join("\n"),
        price: l.total,
        image_url: l.image,
      }),
    );
    router.push("/check");
  }

  const rows = useMemo(() => {
    const scored = listings.map((l, i) => {
      const est = estimates[i];
      const s = est?.est_resale ? dealScore(l.total, est.est_resale, settings) : null;
      return { l, est, s };
    });
    const filtered = dealsOnly ? scored.filter((r) => r.s?.isDeal) : scored;
    // Once scores arrive, best deals first.
    return Object.keys(estimates).length
      ? [...filtered].sort((a, b) => (b.s?.discountPct ?? -999) - (a.s?.discountPct ?? -999))
      : filtered;
  }, [listings, estimates, settings, dealsOnly]);
  const dealCount = rows.filter((r) => r.s?.isDeal).length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Find deals</h1>
        <p className="text-sm text-stone-600">
          Search live listings. Each one gets a resale estimate and is ranked by how far under resale it is, using your rules ({settings.minDiscountPct}% under, ${settings.minProfit} profit).
        </p>
      </div>

      <form onSubmit={search} className="space-y-2 rounded-2xl bg-white p-3 shadow-sm">
        <div className="flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="fur coat, Scotty Cameron putter, Jordan 4…"
            enterKeyHint="search"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2.5 text-base"
          />
          <button disabled={loading} className="rounded-lg bg-emerald-600 px-4 font-semibold text-white disabled:opacity-60">
            {loading ? "…" : "Search"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={dealsOnly} onChange={(e) => setDealsOnly(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
            Deals only
          </label>
          <button type="button" onClick={() => setShowFilters(!showFilters)} className="ml-auto text-emerald-700 underline">
            {showFilters ? "Hide filters" : "Filters & sites"}
          </button>
        </div>
        {showFilters && (
          <div className="space-y-3 border-t border-stone-100 pt-3 text-sm">
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-xs text-stone-500">Max price</span>
                <input inputMode="decimal" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="$ any" className="w-full rounded-lg border border-stone-300 px-2 py-2" />
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Condition</span>
                <select value={condition} onChange={(e) => setCondition(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white px-2 py-2">
                  <option value="used">Used</option>
                  <option value="any">Any</option>
                  <option value="new">New</option>
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Format</span>
                <select value={format} onChange={(e) => setFormat(e.target.value)} className="w-full rounded-lg border border-stone-300 bg-white px-2 py-2">
                  <option value="all">All</option>
                  <option value="buy_it_now">Buy It Now</option>
                  <option value="auction">Auctions</option>
                </select>
              </label>
            </div>
            <div>
              <div className="text-xs text-stone-500">Sites (eBay results show here; the others open as searches)</div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                <label className="flex items-center gap-1.5 text-stone-400">
                  <input type="checkbox" checked disabled className="h-4 w-4" /> eBay
                </label>
                {OTHER_SITES.map((s) => (
                  <label key={s.id} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={sites.includes(s.id)}
                      onChange={(e) => setSites(e.target.checked ? [...sites, s.id] : sites.filter((x) => x !== s.id))}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </form>

      {searched && sites.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
          <span className="shrink-0 self-center text-stone-500">Also on:</span>
          {OTHER_SITES.filter((s) => sites.includes(s.id)).map((s) => (
            <a key={s.id} href={s.url(searched)} target="_blank" rel="noreferrer" className="shrink-0 rounded-full bg-white px-3 py-1.5 font-medium text-stone-700 shadow-sm">
              {s.name} ↗
            </a>
          ))}
        </div>
      )}

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {scoreError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{scoreError} Results are shown without deal scores.</p>}

      {searched && !loading && !error && (
        <p className="text-sm text-stone-600">
          {listings.length} eBay results
          {scoring ? " · estimating resale…" : Object.keys(estimates).length ? ` · ${dealCount} meet your rules` : ""}
        </p>
      )}
      {loading && <p className="animate-pulse text-sm text-stone-500">Searching eBay…</p>}

      <ul className="space-y-2">
        {rows.map(({ l, est, s }) => (
          <li key={l.id} className={`flex gap-3 rounded-2xl bg-white p-2.5 shadow-sm ${s?.isDeal ? "ring-2 ring-emerald-500" : ""}`}>
            <a href={l.url} target="_blank" rel="noreferrer" className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-stone-100">
              {l.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={l.image} alt="" loading="lazy" className="h-full w-full object-cover" />
              )}
            </a>
            <div className="min-w-0 flex-1 space-y-1">
              <a href={l.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm font-medium leading-snug">
                {l.title}
              </a>
              <div className="text-sm">
                <b>{usd(l.price, 2)}</b>
                <span className="text-xs text-stone-500">
                  {l.shipping === null ? " + ship?" : l.shipping === 0 ? " free ship" : ` + ${usd(l.shipping, 2)} ship`}
                  {l.format === "auction" && ` · auction${l.bids !== null ? `, ${l.bids} bids` : ""}`}
                  {l.format === "auction" && timeLeft(l.ends_at) && ` · ${timeLeft(l.ends_at)}`}
                </span>
              </div>
              {s ? (
                <div className="text-xs">
                  <span
                    className={`mr-1 rounded px-1.5 py-0.5 font-semibold ${s.isDeal ? "bg-emerald-600 text-white" : s.discountPct > 0 ? "bg-stone-100 text-stone-700" : "bg-red-50 text-red-700"}`}
                  >
                    {s.isDeal ? "DEAL · " : ""}
                    {s.discountPct >= 0 ? `${s.discountPct}% under` : `${-s.discountPct}% over`}
                  </span>
                  <span className="text-stone-500">
                    resale ~{usd(est!.est_resale)}, {s.estProfit >= 0 ? `profit ~${usd(s.estProfit)}` : `loss ~${usd(-s.estProfit)}`}
                    {est!.confidence === "low" && " (rough guess)"}
                  </span>
                </div>
              ) : scoring ? (
                <div className="h-4 w-32 animate-pulse rounded bg-stone-100" />
              ) : est ? (
                <div className="text-xs text-stone-400">Couldn&apos;t estimate resale</div>
              ) : null}
              <div className="flex gap-3 pt-0.5 text-xs font-medium">
                <button onClick={() => checkDeal(l)} className="text-emerald-700 underline">Check with sold comps</button>
                <a href={l.url} target="_blank" rel="noreferrer" className="text-stone-500 underline">eBay ↗</a>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {Object.keys(estimates).length > 0 && (
        <p className="text-center text-xs text-stone-500">
          Resale estimates are quick AI guesses, not sold comps. Tap &ldquo;Check with sold comps&rdquo; before buying.
        </p>
      )}
    </div>
  );
}
