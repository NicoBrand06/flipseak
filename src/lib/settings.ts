import { useMemo, useSyncExternalStore } from "react";
import type { Settings } from "./types";

/**
 * Default settings. These are PLACEHOLDERS, not current eBay rates: fees change,
 * so check eBay's current fee page and edit them on the Settings screen.
 */
export const DEFAULT_SETTINGS: Settings = {
  feePct: 13.6,
  flatFee: 0.4,
  shipping: { small: 6, medium: 12, large: 20, xlarge: 45, local: 0 },
  minProfit: 40,
  minDiscountPct: 35,
  minOfferPct: 70,
};

const KEY = "flipseak.settings.v1";

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      shipping: { ...DEFAULT_SETTINGS.shipping, ...(parsed.shipping ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  window.localStorage.setItem(KEY, JSON.stringify(s));
}

// ---- React hook: reads settings from localStorage without hydration mismatch ----
// localStorage is a fast local copy. When Supabase is configured the server copy
// wins on page load, so phone and laptop share the same settings.
const listeners = new Set<() => void>();
let pulled = false;

function pullFromServer() {
  if (pulled) return;
  pulled = true;
  fetch("/api/settings")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { settings: Partial<Settings> | null } | null) => {
      if (!d?.settings) return;
      const merged = { ...DEFAULT_SETTINGS, ...d.settings, shipping: { ...DEFAULT_SETTINGS.shipping, ...(d.settings.shipping ?? {}) } };
      const next = JSON.stringify(merged);
      if (window.localStorage.getItem(KEY) !== next) {
        window.localStorage.setItem(KEY, next);
        listeners.forEach((l) => l());
      }
    })
    .catch(() => {});
}

function subscribe(cb: () => void) {
  pullFromServer();
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useSettings(): [Settings, (s: Settings) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(KEY),
    () => null,
  );
  const settings = useMemo(() => (raw === null ? DEFAULT_SETTINGS : loadSettings()), [raw]);
  const set = (s: Settings) => {
    saveSettings(s);
    listeners.forEach((l) => l());
    fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) }).catch(() => {});
  };
  return [settings, set];
}
