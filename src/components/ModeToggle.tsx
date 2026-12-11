"use client";
import { useMode } from "@/lib/mode";

export function ModeToggle() {
  const [mode, setMode] = useMode();
  const opt = (m: "resell" | "personal", label: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      aria-pressed={mode === m}
      className={`flex-1 rounded-lg py-1.5 text-sm font-semibold ${mode === m ? "bg-white text-emerald-800 shadow-sm" : "text-stone-500"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1 rounded-xl bg-stone-200/70 p-1">
      {opt("resell", "Reselling")}
      {opt("personal", "Buying for me")}
    </div>
  );
}
