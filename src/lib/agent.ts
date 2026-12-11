import "server-only";
import { getCachedComps, setCachedComps } from "./cache";
import { estimateItem, evaluateDeal, median } from "./calc";
import { findSoldComps, identifyItems, quickEstimate, type ImageInput } from "./claude";
import { getDb } from "./db";
import {
  budgetDay,
  canSpend,
  listingKey,
  MAX_FULL_CHECKS_PER_CALL,
  quickDiscountPct,
  RESERVE,
  worthFullCheck,
  type IncomingListing,
  type QuickEstimate,
} from "./scan";
import { DEFAULT_SETTINGS } from "./defaults";
import type { Comp, Settings } from "./types";

// Server side of automatic deal finding. Muse (or anything with the API token)
// posts listings here; FlipSeak decides how much to spend on each.

export type ScanOutcome =
  | { status: "duplicate"; previous: string }
  | { status: "skipped"; reason: string; est_resale: number | null; discount_pct: number | null }
  | { status: "unclear"; reason: string }
  | { status: "over_budget"; reason: string }
  | { status: "error"; reason: string }
  | {
      status: "checked";
      verdict: string;
      reason: string;
      est_resale: number;
      max_buy: number;
      target_offer: number | null;
      flip_id: string | null;
    };

export interface ScanResult {
  index: number;
  title: string;
  url: string | null;
  outcome: ScanOutcome;
}

// ---- storage: Supabase when configured, memory otherwise ----
const memSpend = new Map<string, number>();
const memSeen = new Map<string, string>();

export async function getSettings(): Promise<Settings> {
  const db = getDb();
  if (!db) return DEFAULT_SETTINGS;
  const { data } = await db.from("app_settings").select("data").eq("id", 1).maybeSingle();
  const saved = (data?.data ?? {}) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...saved, shipping: { ...DEFAULT_SETTINGS.shipping, ...(saved.shipping ?? {}) } };
}

export async function spentToday(): Promise<number> {
  const day = budgetDay();
  const db = getDb();
  if (!db) return memSpend.get(day) ?? 0;
  const { data } = await db.from("agent_spend").select("usd").eq("day", day).maybeSingle();
  return Number(data?.usd ?? 0);
}

export async function addSpend(usd: number): Promise<void> {
  if (usd <= 0) return;
  const day = budgetDay();
  const db = getDb();
  if (!db) {
    memSpend.set(day, (memSpend.get(day) ?? 0) + usd);
    return;
  }
  // Read-modify-write is fine for one user; worst case a parallel call undercounts by a cent.
  const current = await spentToday();
  await db.from("agent_spend").upsert({ day, usd: Math.round((current + usd) * 1e6) / 1e6 });
}

async function seenBefore(key: string): Promise<string | null> {
  const db = getDb();
  if (!db) return memSeen.get(key) ?? null;
  const { data } = await db.from("agent_seen").select("summary").eq("key", key).maybeSingle();
  return data?.summary ?? null;
}

async function markSeen(key: string, summary: string): Promise<void> {
  const db = getDb();
  if (!db) {
    memSeen.set(key, summary);
    return;
  }
  await db.from("agent_seen").upsert({ key, summary, created_at: new Date().toISOString() });
}

/** Recent sold medians from the comp cache, so quick estimates use real data. */
export async function priceBook(): Promise<string> {
  const db = getDb();
  if (!db) return "";
  const { data } = await db.from("comp_cache").select("key, comps").order("created_at", { ascending: false }).limit(40);
  return (data ?? [])
    .map((r) => {
      const included = (r.comps as Comp[]).filter((c) => c.included);
      const m = median(included.map((c) => c.price));
      return m ? `- ${r.key}: median $${Math.round(m)} (${included.length} sales)` : null;
    })
    .filter(Boolean)
    .join("\n");
}

// ---- the funnel ----

export async function scanListings(listings: IncomingListing[]): Promise<{ results: ScanResult[]; spent_today: number; budget: number }> {
  const settings = await getSettings();
  const results: ScanResult[] = listings.map((l, i) => ({
    index: i,
    title: l.title,
    url: l.url ?? null,
    outcome: { status: "error", reason: "not processed" },
  }));

  // 1. Drop listings we've already paid for.
  const fresh: number[] = [];
  for (let i = 0; i < listings.length; i++) {
    const prev = await seenBefore(listingKey(listings[i]));
    if (prev) results[i].outcome = { status: "duplicate", previous: prev };
    else fresh.push(i);
  }
  if (fresh.length === 0) return { results, spent_today: await spentToday(), budget: settings.dailyBudget };

  // 2. Quick scan, one cheap call for the batch.
  if (!canSpend(await spentToday(), RESERVE.quickScan, settings.dailyBudget)) {
    for (const i of fresh) results[i].outcome = { status: "over_budget", reason: `Daily cap of $${settings.dailyBudget} reached.` };
    return { results, spent_today: await spentToday(), budget: settings.dailyBudget };
  }
  const { estimates, cost_usd } = await quickEstimate(fresh.map((i) => listings[i]), await priceBook());
  await addSpend(cost_usd);
  const byIdx = new Map<number, QuickEstimate>();
  for (const e of estimates) byIdx.set(fresh[e.index], e);

  // 3. Rank candidates by how far under the quick estimate they look.
  const candidates: number[] = [];
  for (const i of fresh) {
    const l = listings[i];
    const q = byIdx.get(i);
    const pct = q?.est_resale && l.price ? quickDiscountPct(l.price, q.est_resale) : null;
    if (q && worthFullCheck(l.price, q, settings.scanMinDiscountPct)) {
      candidates.push(i);
    } else {
      const reason = !l.price
        ? "No asking price."
        : !q || q.est_resale === null
          ? "Couldn't tell what it is."
          : `Looks ${pct}% under resale (needs ${settings.scanMinDiscountPct}%+). ${q.reason}`;
      results[i].outcome = { status: "skipped", reason, est_resale: q?.est_resale ?? null, discount_pct: pct };
      await markSeen(listingKey(l), `skipped: ${reason}`);
    }
  }
  candidates.sort((a, b) => {
    const da = quickDiscountPct(listings[a].price!, byIdx.get(a)!.est_resale!);
    const db_ = quickDiscountPct(listings[b].price!, byIdx.get(b)!.est_resale!);
    return db_ - da;
  });

  // 4. Full checks for the best few, within budget. Leftovers are NOT marked
  // seen, so Muse can send them again tomorrow.
  for (const [n, i] of candidates.entries()) {
    if (n >= MAX_FULL_CHECKS_PER_CALL) {
      results[i].outcome = { status: "over_budget", reason: `Only ${MAX_FULL_CHECKS_PER_CALL} full checks per request. Send it again.` };
      continue;
    }
    if (!canSpend(await spentToday(), RESERVE.fullCheck, settings.dailyBudget)) {
      results[i].outcome = { status: "over_budget", reason: `Daily cap of $${settings.dailyBudget} reached. Send it again tomorrow.` };
      continue;
    }
    try {
      results[i].outcome = await fullCheck(listings[i], settings);
      const o = results[i].outcome;
      await markSeen(listingKey(listings[i]), o.status === "checked" ? `${o.verdict} (max $${o.max_buy})` : o.status);
    } catch (err) {
      results[i].outcome = { status: "error", reason: err instanceof Error ? err.message : "Full check failed." };
    }
  }

  return { results, spent_today: await spentToday(), budget: settings.dailyBudget };
}

async function fullCheck(l: IncomingListing, settings: Settings): Promise<ScanOutcome> {
  const text = [l.title, l.price !== null ? `Price: $${l.price}` : null, l.location && `Location: ${l.location}`, l.description]
    .filter(Boolean)
    .join("\n");
  const images: ImageInput[] = l.image_url ? [{ url: l.image_url }] : [];

  let identified;
  try {
    identified = await identifyItems(images, text);
  } catch (err) {
    // Image links can expire or be blocked; retry once with text only.
    if (images.length === 0) throw err;
    identified = await identifyItems([], text);
  }
  await addSpend(identified.cost_usd);
  if (identified.needs_clarification || identified.items.length === 0)
    return { status: "unclear", reason: identified.clarify_reason ?? "Couldn't identify the item." };

  const comps: Record<string, Comp[]> = {};
  for (const item of identified.items) {
    const cached = await getCachedComps(item.search_query);
    if (cached) {
      comps[item.id] = cached.comps;
      continue;
    }
    const found = await findSoldComps(item);
    await addSpend(found.cost_usd);
    comps[item.id] = found.comps;
    if (found.comps.length > 0) await setCachedComps(item.search_query, found.comps);
  }

  const asking = l.price ?? identified.asking_price ?? 0;
  const estimates = identified.items.map((it) => estimateItem(it, comps[it.id] ?? [], settings));
  const result = evaluateDeal(identified.items, estimates, asking, settings);

  let flip_id: string | null = null;
  if (result.verdict === "BUY" || result.verdict === "NEGOTIATE") {
    const db = getDb();
    if (db) {
      const items = identified.items;
      const label = items.length === 1 ? items[0].label : `Bundle (${items.length}): ${items.map((i) => i.label).join(" + ")}`.slice(0, 300);
      const { data } = await db
        .from("flips")
        .insert({
          status: "watching",
          label,
          item_type: items.length === 1 ? items[0].item_type : "bundle",
          items,
          comps,
          asking_price: asking || null,
          verdict: result.verdict,
          est_resale: result.totalResale || null,
          est_net_proceeds: result.netProceeds || null,
          max_buy: result.maxBuyPrice,
          notes: [`Found by Muse.`, l.url && `Listing: ${l.url}`, l.location && `Location: ${l.location}`].filter(Boolean).join("\n"),
        })
        .select("id")
        .single();
      flip_id = data?.id ?? null;
    }
  }

  return {
    status: "checked",
    verdict: result.verdict,
    reason: result.reason,
    est_resale: result.totalResale,
    max_buy: result.maxBuyPrice,
    target_offer: result.targetOffer,
    flip_id,
  };
}
