import "server-only";
import { getDb } from "./db";
import type { Comp } from "./types";

// Comp searches are the expensive part of a check (web search is billed per
// search), so results are cached per normalized search query for 7 days.
// Uses Supabase when configured, otherwise an in-memory map (fine for local dev).

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const memory = new Map<string, { comps: Comp[]; at: number }>();

export function cacheKey(query: string): string {
  return query.toLowerCase().replace(/[^a-z0-9.° ]+/g, " ").replace(/\s+/g, " ").trim();
}

export async function getCachedComps(query: string): Promise<{ comps: Comp[]; at: string } | null> {
  const key = cacheKey(query);
  const db = getDb();
  if (db) {
    const { data } = await db.from("comp_cache").select("comps, created_at").eq("key", key).maybeSingle();
    if (data && Date.now() - new Date(data.created_at).getTime() < TTL_MS)
      return { comps: data.comps as Comp[], at: data.created_at };
    return null;
  }
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return { comps: hit.comps, at: new Date(hit.at).toISOString() };
  return null;
}

export async function setCachedComps(query: string, comps: Comp[]): Promise<void> {
  const key = cacheKey(query);
  const db = getDb();
  if (db) {
    await db.from("comp_cache").upsert({ key, comps, created_at: new Date().toISOString() });
    return;
  }
  memory.set(key, { comps, at: Date.now() });
}
