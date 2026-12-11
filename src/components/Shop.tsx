"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { usd } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { useMode } from "@/lib/mode";
import { dealScore, OTHER_SITES, priceScore } from "@/lib/shop";
import { ModeToggle } from "./ModeToggle";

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
  const [mode] = useMode();
  const personal = mode === "personal";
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
      const s = !est?.est_resale
        ? null
        : personal
          ? { ...priceScore(l.total, est.est_resale, settings), estProfit: 0 }
          : dealScore(l.total, est.est_resale, settings);
      return { l, est, s };
    });
    const filtered = dealsOnly ? scored.filter((r) => r.s?.isDeal) : scored;
    // Once scores arrive, best deals first.
    return Object.keys(estimates).length
      ? [...filtered].sort((a, b) => (b.s?.discountPct ?? -999) - (a.s?.discountPct ?? -999))
      : filtered;
  }, [listings, estimates, settings, dealsOnly, personal]);
  const dealCount = rows.filter((r) => r.s?.isDeal).length;

  return (
    <div data-wide className="space-y-4">
      <div className="max-w-2xl space-y-4">
      <ModeToggle />
      <div>
        <h1 className="text-2xl font-bold">Find deals</h1>
        <p className="text-sm text-stone-600">
          {personal
            ? `Search live listings, ranked by how far under the usual used price they are. A great price is ${settings.personalMinDiscountPct}%+ under.`
            : `Search live listings, ranked by how far under resale they are, using your flip rules (${settings.minDiscountPct}% under, $${settings.minProfit} profit).`}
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
            {personal ? "Great prices only" : "Deals only"}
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

      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {scoreError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{scoreError} Results are shown without deal scores.</p>}

      {searched && !loading && !error && (
        <p className="text-sm text-stone-600">
          {listings.length} eBay results
          {scoring ? " · estimating resale…" : Object.keys(estimates).length ? ` · ${dealCount} meet your rules` : ""}
        </p>
      )}
      {loading && <p className="animate-pulse text-sm text-stone-500">Searching eBay…</p>}

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {rows.map(({ l, est, s }) => {
          const left = l.format === "auction" ? timeLeft(l.ends_at) : null;
          const badgeTone = !s ? "" : s.isDeal ? "bg-emerald-600 text-white" : s.discountPct > 0 ? "bg-white/90 text-stone-800" : "bg-red-600 text-white";
          return (
            <li
              key={l.id}
              className={`flex flex-col overflow-hidden rounded-xl bg-white shadow-sm ${s?.isDeal ? "ring-2 ring-emerald-500" : "ring-1 ring-stone-200"}`}
            >
              <a href={l.url} target="_blank" rel="noreferrer" className="relative block aspect-[2/1] overflow-hidden bg-stone-100">
                {l.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                )}
                {s ? (
                  <span className={`absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-xs font-bold shadow ${badgeTone}`}>
                    {s.discountPct >= 0 ? `−${s.discountPct}%` : `+${-s.discountPct}%`}
                    {s.isDeal && (personal ? " GREAT" : " DEAL")}
                  </span>
                ) : scoring ? (
                  <span className="absolute left-1.5 top-1.5 h-5 w-12 animate-pulse rounded-md bg-white/80" />
                ) : null}
                {l.format === "auction" && (
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {l.bids ?? 0} bids{left ? ` · ${left}` : ""}
                  </span>
                )}
              </a>
              <div className="flex flex-col gap-0.5 px-2 py-1.5">
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-base font-bold leading-tight">{usd(l.total)}</span>
                  {s && !personal && (
                    <span className={`text-xs font-semibold ${s.estProfit >= settings.minProfit ? "text-emerald-700" : s.estProfit >= 0 ? "text-stone-600" : "text-red-600"}`}>
                      {s.estProfit >= 0 ? `+${usd(s.estProfit)}` : `−${usd(-s.estProfit)}`} profit
                    </span>
                  )}
                  {s && personal && s.discountPct > 0 && est?.est_resale && (
                    <span className="text-xs font-semibold text-emerald-700">save ~{usd(est.est_resale - l.total)}</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-stone-500">
                  <span className="truncate">
                    {est?.est_resale ? `vs ~${usd(est.est_resale)}${est.confidence === "low" ? "?" : ""} · ` : ""}
                    {l.shipping === null ? "+ship?" : l.shipping === 0 ? "free ship" : `incl. ${usd(l.shipping)} ship`}
                  </span>
                  <button onClick={() => checkDeal(l)} className="shrink-0 font-semibold text-emerald-700" title={personal ? "Compare sold prices" : "Check with sold comps"}>
                    {personal ? "Compare →" : "Check →"}
                  </button>
                </div>
                <a href={l.url} target="_blank" rel="noreferrer" title={l.title} className="truncate text-xs text-stone-700">
                  {l.title}
                </a>
              </div>
            </li>
          );
        })}
      </ul>

      {Object.keys(estimates).length > 0 && (
        <p className="text-center text-xs text-stone-500">
          Price estimates are quick AI guesses, not sold comps. Tap &ldquo;{personal ? "Compare" : "Check"}&rdquo; on a listing to confirm with sold comps before buying.
        </p>
      )}
    </div>
  );
}
