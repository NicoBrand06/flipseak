"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { usd } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { useMode } from "@/lib/mode";
import { dealScore, priceScore, SEARCH_SITES } from "@/lib/shop";
import { ModeToggle } from "./ModeToggle";

interface Listing {
  id: string;
  source: string; // "ebay" or a SEARCH_SITES id
  checked_at?: string; // other sites: when FlipSeak opened the page and saw it for sale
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
const ALL_SITES = [{ id: "ebay", name: "eBay" }, ...SEARCH_SITES.map((s) => ({ id: s.id, name: s.name }))];
const SITE_NAME: Record<string, string> = Object.fromEntries(ALL_SITES.map((s) => [s.id, s.name]));
const DEFAULT_SITES = ["ebay", "depop", "poshmark", "mercari"];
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
  // Drop ids from older versions (e.g. "ebay_sold") that aren't searchable.
  return [useMemo(() => raw.split(",").filter((id) => id in SITE_NAME), [raw]), writeSites];
}

function timeLeft(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  return h >= 48 ? `${Math.floor(h / 24)}d left` : h >= 1 ? `${h}h left` : `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

function ago(iso: string | undefined, now: number): string | null {
  if (!iso) return null;
  const m = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(m)) return null;
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;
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
  const [ebayState, setEbayState] = useState<"off" | "loading" | "done" | "no_keys" | "error">("off");
  const [othersState, setOthersState] = useState<"off" | "loading" | "done" | "error">("off");
  const [scoring, setScoring] = useState(0); // batches still being scored
  const [error, setError] = useState<string | null>(null);
  const [othersError, setOthersError] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [estimates, setEstimates] = useState<Record<string, Estimate>>({});
  const [now, setNow] = useState(0);
  const [otherStats, setOtherStats] = useState<{ opened: number; for_sale: number; sold: number; unclear: number } | null>(null);
  const loading = ebayState === "loading" && othersState !== "done";
  const otherSites = sites.filter((id) => id !== "ebay");

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    const query = q.trim();
    if (query.length < 2 || sites.length === 0) return;
    setError(null);
    setOthersError(null);
    setScoreError(null);
    setListings([]);
    setEstimates({});
    setOtherStats(null);
    setSearched(query);
    const max = parseFloat(maxPrice) > 0 ? parseFloat(maxPrice) : undefined;

    // eBay (fast, official API) and the other sites (AI search, slower) run side by side.
    if (sites.includes("ebay")) {
      setEbayState("loading");
      const params = new URLSearchParams({ q: query, condition, format });
      if (max) params.set("maxPrice", String(max));
      fetch(`/api/shop/search?${params}`)
        .then(async (res) => {
          const d = await res.json().catch(() => ({}));
          if (res.status === 503 && d.code === "no_ebay") return setEbayState("no_keys");
          if (!res.ok) throw new Error(d.error || "eBay search failed.");
          setEbayState("done");
          add((d.listings as Omit<Listing, "source">[]).map((l) => ({ ...l, source: "ebay" })));
        })
        .catch((err) => {
          setEbayState("error");
          setError(err instanceof Error ? err.message : "eBay search failed.");
        });
    } else setEbayState("off");

    if (otherSites.length > 0) searchOthers(query, max, []);
    else setOthersState("off");
  }

  // Other sites (AI search + live check). Also used by "More from other sites",
  // which passes the listings already shown so the next batch is all new.
  function searchOthers(query: string, max: number | undefined, exclude: string[]) {
    setOthersState("loading");
    setOthersError(null);
    fetch("/api/shop/others", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: query, sites: otherSites, maxPrice: max, condition, exclude }),
    })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Couldn't search the other sites.");
        setOthersState("done");
        if (d.stats)
          setOtherStats((prev) =>
            prev && exclude.length
              ? { opened: prev.opened + d.stats.opened, for_sale: prev.for_sale + d.stats.for_sale, sold: prev.sold + d.stats.sold, unclear: prev.unclear + d.stats.unclear }
              : d.stats,
          );
        add(d.listings);
      })
      .catch((err) => {
        setOthersState("error");
        setOthersError(err instanceof Error ? err.message : "Couldn't search the other sites.");
      });
  }

  function add(items: Listing[]) {
    setNow(() => Date.now());
    setListings((prev) => {
      const have = new Set(prev.map((l) => l.id));
      return [...prev, ...items.filter((l) => !have.has(l.id))];
    });
    if (items.length > 0) score(items);
  }

  function moreFromOthers() {
    const max = parseFloat(maxPrice) > 0 ? parseFloat(maxPrice) : undefined;
    searchOthers(searched, max, listings.filter((l) => l.source !== "ebay").map((l) => l.url));
  }

  async function score(items: Listing[]) {
    setScoring((n) => n + 1);
    try {
      const res = await fetch("/api/shop/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listings: items.map((l) => ({
            title: l.title,
            image: l.image,
            details: [l.condition && `Condition: ${l.condition}`, `Listed on ${SITE_NAME[l.source] ?? l.source}`].filter(Boolean).join(". "),
          })),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't estimate resale.");
      const byId = Object.fromEntries(
        (d.estimates as Estimate[]).filter((e) => items[e.index]).map((e) => [items[e.index].id, e]),
      );
      setEstimates((prev) => ({ ...prev, ...byId }));
    } catch (err) {
      setScoreError(err instanceof Error ? err.message : "Couldn't estimate resale.");
    } finally {
      setScoring((n) => n - 1);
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
    const scored = listings.map((l) => {
      const est = estimates[l.id];
      const s = !est?.est_resale
        ? null
        : personal
          ? { ...priceScore(l.total, est.est_resale, settings), estProfit: 0 }
          : dealScore(l.total, est.est_resale, settings);
      // A low-confidence guess can be wildly off (a $2,000 mink "worth ~$90"), so
      // it gets no score, no DEAL badge, and sorts after the confident ones.
      const unsure = est?.confidence === "low";
      return { l, est, s: unsure ? null : s, unsure };
    });
    const filtered = dealsOnly ? scored.filter((r) => r.s?.isDeal) : scored;
    // Once scores arrive, best deals first.
    return Object.keys(estimates).length
      ? [...filtered].sort((a, b) => (b.s?.discountPct ?? (b.unsure ? -998 : -999)) - (a.s?.discountPct ?? (a.unsure ? -998 : -999)))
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
              <div className="text-xs text-stone-500">Sites to search</div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                <button type="button" onClick={() => setSites(sites.length === ALL_SITES.length ? ["ebay"] : ALL_SITES.map((x) => x.id))} className="text-emerald-700 underline">
                  {sites.length === ALL_SITES.length ? "Only eBay" : "Select all"}
                </button>
                {ALL_SITES.map((x) => (
                  <label key={x.id} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={sites.includes(x.id)}
                      onChange={(e) => setSites(e.target.checked ? [...sites, x.id] : sites.filter((id) => id !== x.id))}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    {x.name}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-xs text-stone-500">
                eBay results are instant. For the other sites, FlipSeak searches the web and opens each listing to make sure it&apos;s still for sale (about 30–60 seconds, roughly 10¢ a search, counted toward your daily cap). FB Marketplace listings are mostly behind a login, so few show up.
              </p>
            </div>
          </div>
        )}
      </form>

      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {scoreError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{scoreError} Results are shown without deal scores.</p>}

      {othersError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{othersError}</p>}
      {searched && (
        <p className="text-sm text-stone-600">
          {listings.length} results
          {ebayState === "loading" && " · searching eBay…"}
          {ebayState === "no_keys" && " · eBay not connected yet"}
          {othersState === "loading" && (
            <span className="animate-pulse"> · checking {otherSites.map((id) => SITE_NAME[id]).join(", ")} (30–60s)…</span>
          )}
          {scoring > 0 ? " · estimating resale…" : Object.keys(estimates).length ? ` · ${dealCount} meet your rules` : ""}
        </p>
      )}
      {otherStats && otherStats.opened > 0 && (
        <p className="-mt-2 text-xs text-stone-500">
          Opened {otherStats.opened} listings on other sites: {otherStats.for_sale} still for sale (shown)
          {otherStats.sold > 0 && `, ${otherStats.sold} already sold`}
          {otherStats.unclear > 0 && `, ${otherStats.unclear} wouldn't load or unclear`}. Only confirmed ones are shown.
        </p>
      )}
      {loading && listings.length === 0 && <p className="animate-pulse text-sm text-stone-500">Searching…</p>}

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {rows.map(({ l, est, s, unsure }) => {
          const left = l.format === "auction" ? timeLeft(l.ends_at) : null;
          const badgeTone = !s ? "" : s.isDeal ? "bg-emerald-600 text-white" : s.discountPct > 0 ? "bg-white/90 text-stone-800" : "bg-red-600 text-white";
          return (
            <li
              key={l.id}
              className={`flex flex-col overflow-hidden rounded-xl bg-white shadow-sm ${s?.isDeal ? "ring-2 ring-emerald-500" : "ring-1 ring-stone-200"}`}
            >
              <a href={l.url} target="_blank" rel="noreferrer" className="relative block aspect-[2/1] overflow-hidden bg-stone-100">
                {!l.image && (
                  <span className="absolute inset-0 flex items-center justify-center px-2 text-center text-xs text-stone-400">
                    No photo · tap to view on {SITE_NAME[l.source] ?? "site"}
                  </span>
                )}
                {l.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                )}
                {s ? (
                  <span className={`absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-xs font-bold shadow ${badgeTone}`}>
                    {s.discountPct >= 0 ? `${s.discountPct}% under` : `${-s.discountPct}% over`}
                    {s.isDeal && (personal ? " · GREAT" : " · DEAL")}
                  </span>
                ) : unsure ? (
                  <span className="absolute left-1.5 top-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-xs font-bold text-stone-500 shadow" title="Not enough info to estimate. Tap Check for sold comps.">
                    ? unsure
                  </span>
                ) : scoring ? (
                  <span className="absolute left-1.5 top-1.5 h-5 w-12 animate-pulse rounded-md bg-white/80" />
                ) : null}
                {l.source !== "ebay" && (
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {SITE_NAME[l.source] ?? l.source}
                    {l.checked_at && ` · ✓ for sale ${ago(l.checked_at, now)}`}
                  </span>
                )}
                {l.format === "auction" && (
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {l.bids ?? 0} bids{left ? ` · ${left}` : ""}
                  </span>
                )}
              </a>
              <div className="flex flex-col gap-0.5 px-2 py-1.5">
                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-base font-bold leading-tight" title="What you'd pay, including known shipping">
                    <span className="mr-1 text-[10px] font-semibold uppercase text-stone-400">Buy</span>
                    {usd(l.total)}
                  </span>
                  {s && !personal && (
                    <span className={`text-xs font-semibold ${s.estProfit >= settings.minProfit ? "text-emerald-700" : s.estProfit >= 0 ? "text-stone-600" : "text-red-600"}`}>
                      {s.estProfit >= 0 ? `+${usd(s.estProfit)} profit` : `${usd(-s.estProfit)} loss`}
                    </span>
                  )}
                  {s && personal && (
                    <span className={`text-xs font-semibold ${s.discountPct > 0 ? "text-emerald-700" : "text-red-600"}`}>
                      {est?.est_resale && (s.discountPct > 0 ? `save ~${usd(est.est_resale - l.total)}` : `${usd(l.total - est.est_resale)} over`)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-stone-500">
                  <span className="truncate">
                    {est?.est_resale
                      ? `${personal ? "Usually" : "Resells"} ~${usd(est.est_resale)}${unsure ? "?" : ""} · `
                      : est
                        ? "Value unknown · "
                        : ""}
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

      {searched && otherSites.length > 0 && othersState !== "loading" && othersState !== "off" && (
        <div className="text-center">
          <button onClick={moreFromOthers} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-emerald-700 shadow-sm ring-1 ring-stone-200">
            More from {otherSites.map((id) => SITE_NAME[id]).join(", ")} (~10¢)
          </button>
        </div>
      )}
      {othersState === "loading" && listings.length > 0 && (
        <p className="animate-pulse text-center text-sm text-stone-500">Finding more on other sites (30–60s)…</p>
      )}

      {Object.keys(estimates).length > 0 && (
        <p className="text-center text-xs text-stone-500">
          Price estimates are quick AI guesses, not sold comps. Tap &ldquo;{personal ? "Compare" : "Check"}&rdquo; on a listing to confirm with sold comps before buying.
        </p>
      )}
    </div>
  );
}
