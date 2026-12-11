"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { actualProfit, dashboard, STATUS_LABELS, STATUSES, type Flip, type FlipStatus } from "@/lib/flips";
import { usd } from "@/lib/format";
import { STATUS_STYLE } from "@/components/statusStyle";


export default function LogPage() {
  const [flips, setFlips] = useState<Flip[] | null>(null);
  const [error, setError] = useState<{ message: string; noDb: boolean } | null>(null);
  const [filter, setFilter] = useState<FlipStatus | "all">("all");

  useEffect(() => {
    fetch("/api/flips")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) setError({ message: d.error, noDb: d.code === "no_db" });
        else setFlips(d.flips);
      })
      .catch(() => setError({ message: "Couldn't load the log.", noDb: false }));
  }, []);

  const d = useMemo(() => dashboard(flips ?? []), [flips]);
  const shown = (flips ?? []).filter((f) => filter === "all" || f.status === filter);

  if (error) {
    return (
      <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h1 className="text-xl font-bold">Flip Log</h1>
        <p className="text-sm text-red-700">{error.message}</p>
        {error.noDb && (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-700">
            <li>Create a free project at supabase.com.</li>
            <li>SQL Editor → paste <code>supabase/schema.sql</code> → Run.</li>
            <li>Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local and restart.</li>
          </ol>
        )}
      </div>
    );
  }
  if (!flips) return <p className="animate-pulse text-stone-500">Loading your flips…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <h1 className="text-2xl font-bold">Flip Log</h1>
        <a href="/api/flips/export" download className="text-sm font-medium text-emerald-700">Export CSV</a>
      </div>

      {/* Key metric */}
      <section className="rounded-2xl bg-emerald-700 p-4 text-white shadow-sm">
        <div className="text-xs uppercase tracking-wide opacity-80">Estimate accuracy</div>
        {d.accuracyPct === null ? (
          <p className="mt-1 text-sm opacity-90">
            Shows up after your first sale. It compares what FlipSeak estimated with what things actually sold for.
          </p>
        ) : (
          <>
            <div className="text-4xl font-black">{Math.round(d.accuracyPct)}%</div>
            <p className="text-sm opacity-90">
              {Math.round(d.within15Pct ?? 0)}% of sales landed within ±15% of the estimate · {d.accuracySample} sold
              {d.biasPct !== null && Math.abs(d.biasPct) >= 3 && (
                <> · estimates run {d.biasPct > 0 ? "low" : "high"} by {Math.abs(Math.round(d.biasPct))}% on average</>
              )}
            </p>
          </>
        )}
      </section>

      <section className="grid grid-cols-2 gap-2">
        <Stat label="Total profit" value={usd(d.totalProfit)} />
        <Stat label="Average ROI" value={d.avgRoiPct === null ? "—" : `${Math.round(d.avgRoiPct)}%`} />
        <Stat label="Avg days to sell" value={d.avgDaysToSell === null ? "—" : `${Math.round(d.avgDaysToSell)} days`} />
        <Stat label="Money in unsold stock" value={usd(d.capitalTiedUp)} />
      </section>

      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 text-sm">
        {(["all", ...STATUSES] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 font-medium ${filter === s ? "bg-stone-800 text-white" : "bg-white text-stone-600 shadow-sm"}`}
          >
            {s === "all" ? `All ${flips.length}` : `${STATUS_LABELS[s]} ${d.counts[s]}`}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-500 shadow-sm">
          {flips.length === 0 ? (
            <>Nothing here yet. <Link href="/check" className="text-emerald-700 underline">Check a deal</Link> and tap Save.</>
          ) : (
            "No flips with this status."
          )}
        </p>
      ) : (
        <ul className="space-y-2">
          {shown.map((f) => (
            <li key={f.id}>
              <Link href={`/log/${f.id}`} className="block rounded-2xl bg-white p-3 shadow-sm active:bg-stone-50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{f.label}</div>
                    <div className="text-xs text-stone-500">
                      {new Date(f.created_at).toLocaleDateString()} · asked {usd(f.asking_price)} · est. {usd(f.est_resale)}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[f.status]}`}>
                    {STATUS_LABELS[f.status]}
                  </span>
                </div>
                <RowNumbers f={f} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RowNumbers({ f }: { f: Flip }) {
  const p = actualProfit(f);
  if (f.status === "sold" && p !== null)
    return (
      <div className={`mt-1 text-sm font-semibold ${p >= 0 ? "text-emerald-700" : "text-red-600"}`}>
        {p >= 0 ? "+" : ""}{usd(p)} profit · sold {usd(f.sale_price)}
      </div>
    );
  if ((f.status === "bought" || f.status === "listed") && f.buy_price !== null)
    return <div className="mt-1 text-sm text-stone-700">Paid {usd(f.buy_price)}{f.listed_price ? ` · listed at ${usd(f.listed_price)}` : ""}</div>;
  return null;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 shadow-sm">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-xs text-stone-500">{label}</div>
    </div>
  );
}
