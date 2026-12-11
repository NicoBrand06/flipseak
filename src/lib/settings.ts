import { useMemo, useSyncExternalStore } from "react";
import type { Settings } from "./types";

/**
 * Default settings. These are PLACEHOLDERS, not current eBay rates: fees change,
 * so check eBay's current fee page and edit them on the Settings screen.
 */
export const DEFAULT_SETTINGS: Settings = {
  feePct: 13.6,
  flatFee: 0.4,
  shipping: { club: 20, putter: 20, iron_set: 40, full_set: 70, other: 20 },
  minProfit: 40,
  minDiscountPct: 40,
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
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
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
  };
  return [settings, set];
}
