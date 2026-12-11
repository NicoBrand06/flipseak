"use client";
import { useSyncExternalStore } from "react";

// "resell" = flipping for profit (fees, shipping, your profit rules).
// "personal" = buying for yourself: is this a good price vs what it usually sells for?
export type Mode = "resell" | "personal";
const KEY = "flipseak.mode";
const listeners = new Set<() => void>();

export function useMode(): [Mode, (m: Mode) => void] {
  const mode = useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => (localStorage.getItem(KEY) === "personal" ? "personal" : "resell"),
    () => "resell" as Mode,
  ) as Mode;
  const set = (m: Mode) => {
    localStorage.setItem(KEY, m);
    listeners.forEach((l) => l());
  };
  return [mode, set];
}
