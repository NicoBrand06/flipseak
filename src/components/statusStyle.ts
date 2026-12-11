import type { FlipStatus } from "@/lib/flips";

export const STATUS_STYLE: Record<FlipStatus, string> = {
  watching: "bg-sky-100 text-sky-800",
  bought: "bg-violet-100 text-violet-800",
  listed: "bg-amber-100 text-amber-800",
  sold: "bg-emerald-100 text-emerald-800",
  passed: "bg-stone-200 text-stone-600",
};
