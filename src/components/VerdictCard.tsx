"use client";
import { useState } from "react";
import type { DealResult } from "@/lib/calc";
import { usd } from "@/lib/format";

const STYLE: Record<DealResult["verdict"], { bg: string; label: string }> = {
  BUY: { bg: "bg-emerald-600", label: "BUY" },
  NEGOTIATE: { bg: "bg-amber-500", label: "NEGOTIATE" },
  PASS: { bg: "bg-stone-700", label: "PASS" },
  NEED_COMPS: { bg: "bg-stone-400", label: "NEEDS COMPS" },
};

export function VerdictCard({ result, message, onMessageChange }: { result: DealResult; message: string | null; onMessageChange: (m: string) => void }) {
  const [copied, setCopied] = useState(false);
  const style = STYLE[result.verdict];
  const ready = result.verdict !== "NEED_COMPS";

  return (
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className={`${style.bg} px-4 py-3 text-white`}>
        <div className="text-3xl font-black tracking-tight">{style.label}</div>
        <p className="text-sm opacity-95">{result.reason}</p>
      </div>

      {ready && (
        <p className="px-4 pt-2 text-xs text-stone-500">If you pay the asking price of {usd(result.askingPrice)} (green meets your rules, red misses):</p>
      )}
      {ready && (
        <dl className="grid grid-cols-3 gap-px bg-stone-100 text-center">
          <Stat label="Net profit" value={usd(result.netProfit)} good={result.meetsProfit} />
          <Stat label="Under resale" value={`${Math.round(result.discountPct)}%`} good={result.meetsDiscount} />
          <Stat label="ROI" value={`${Math.round(result.roiPct)}%`} good={result.meetsProfit && result.meetsDiscount} />
        </dl>
      )}

      {ready && (
        <details className="border-t border-stone-100 px-4 py-2 text-sm">
          <summary className="cursor-pointer py-1 text-stone-600">How this was calculated</summary>
          <table className="mt-2 w-full">
            <tbody className="[&_td]:py-0.5 [&_td:last-child]:text-right">
              <tr><td>Estimated resale (median of comps)</td><td>{usd(result.totalResale)}</td></tr>
              <tr><td>− Selling fees</td><td>{usd(result.totalFees, 2)}</td></tr>
              <tr><td>− Shipping</td><td>{usd(result.totalShipping)}</td></tr>
              <tr className="font-semibold"><td>= Money back</td><td>{usd(result.netProceeds, 2)}</td></tr>
              <tr><td>− Asking price</td><td>{usd(result.askingPrice)}</td></tr>
              <tr className="font-semibold"><td>= Net profit</td><td>{usd(result.netProfit, 2)}</td></tr>
              <tr className="text-emerald-700"><td>Most you should pay</td><td>{usd(result.maxBuyPrice)}</td></tr>
            </tbody>
          </table>
        </details>
      )}

      {result.lowConfidence.length > 0 && (
        <ul className="space-y-1 border-t border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          {result.lowConfidence.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}

      {result.verdict === "NEGOTIATE" && message !== null && (
        <div className="space-y-2 border-t border-stone-100 p-4">
          <div className="text-sm">
            Offer <b>{usd(result.targetOffer)}</b> · walk away above <b>{usd(result.maxBuyPrice)}</b>
          </div>
          <textarea
            value={message}
            onChange={(e) => onMessageChange(e.target.value)}
            rows={4}
            className="w-full rounded-lg border border-stone-300 p-2 text-sm"
          />
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(message);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="w-full rounded-lg bg-amber-500 py-2.5 font-semibold text-white"
          >
            {copied ? "Copied ✓" : "Copy offer message"}
          </button>
          <p className="text-center text-xs text-stone-500">FlipSeak never sends messages. Paste it into Messenger yourself.</p>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, good }: { label: string; value: string; good: boolean }) {
  return (
    <div className="bg-white px-2 py-3">
      <dd className={`text-xl font-bold ${good ? "text-emerald-700" : "text-red-600"}`}>{value}</dd>
      <dt className="text-xs text-stone-500">{label}</dt>
    </div>
  );
}
