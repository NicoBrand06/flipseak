"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { estimateItem, evaluateDeal, offerMessage } from "@/lib/calc";
import { resizeImage, type ResizedImage } from "@/lib/image";
import { useMode } from "@/lib/mode";
import { useSettings } from "@/lib/settings";
import type { Comp, Item } from "@/lib/types";
import { ItemCard, type CompState } from "./ItemCard";
import { SaveToLog } from "./SaveToLog";
import { ModeToggle } from "./ModeToggle";
import { PriceCard } from "./PriceCard";
import { VerdictCard } from "./VerdictCard";

interface Identified {
  asking_price: number | null;
  needs_clarification: boolean;
  clarify_reason: string | null;
  is_bundle: boolean;
  listing_summary: string;
  warnings: string[];
  items: Item[];
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export function DealChecker() {
  const [settings] = useSettings();
  const [mode] = useMode();

  // Input
  const [images, setImages] = useState<ResizedImage[]>([]);
  const [text, setText] = useState("");
  const [asking, setAsking] = useState("");
  // Photo link from a Shop result (sent to Claude by URL, not uploaded).
  const [remoteImage, setRemoteImage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Results
  const [phase, setPhase] = useState<"input" | "identifying" | "results">("input");
  const [error, setError] = useState<string | null>(null);
  const [identified, setIdentified] = useState<Identified | null>(null);
  // A poor screenshot pauses here (before any paid comp searches) so the user can clarify.
  const [unclear, setUnclear] = useState<Identified | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [comps, setComps] = useState<Record<string, CompState>>({});
  const [shipping, setShipping] = useState<Record<string, number | undefined>>({});
  const [message, setMessage] = useState<string | null>(null);

  async function addFiles(files: FileList | File[] | null) {
    if (!files) return;
    const room = 4 - images.length;
    const picked = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, room);
    if (picked.length === 0) return;
    try {
      const resized = await Promise.all(picked.map((f) => resizeImage(f)));
      const all = [...images, ...resized];
      setImages(all);
      // One-step flow: the first screenshot(s) start the check right away.
      // Price and details are read from the image, so there's nothing to type.
      if (images.length === 0 && !text.trim() && !unclear) check(all);
    } catch {
      setError("Couldn't read that image. Try a PNG or JPEG screenshot.");
    }
  }

  // Arriving from the Shop page: fill in the listing and start the check.
  useEffect(() => {
    const raw = sessionStorage.getItem("flipseak.prefill");
    if (!raw) return;
    sessionStorage.removeItem("flipseak.prefill");
    Promise.resolve().then(() => {
      try {
        const p = JSON.parse(raw) as { text: string; price: number | null; image_url: string | null };
        setText(p.text);
        if (p.price) setAsking(String(p.price));
        setRemoteImage(p.image_url);
        checkRef.current([], p.text, p.image_url, p.price);
      } catch {
        /* ignore bad prefill */
      }
    });
  }, []);

  // Paste a screenshot from the clipboard anywhere on the page (⌘V / long-press Paste).
  const addFilesRef = useRef(addFiles);
  const checkRef = useRef(check);
  useEffect(() => {
    addFilesRef.current = addFiles;
    checkRef.current = check;
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      e.preventDefault();
      addFilesRef.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  async function loadComps(item: Item, refresh = false) {
    setComps((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { comps: [] }), status: "loading", error: undefined } }));
    try {
      const data = await postJson<{ comps: Comp[]; cached: boolean; notes: string | null }>("/api/comps", { item, refresh });
      setComps((prev) => ({ ...prev, [item.id]: { status: "done", comps: data.comps, cached: data.cached, notes: data.notes } }));
    } catch (e) {
      setComps((prev) => ({ ...prev, [item.id]: { status: "error", comps: prev[item.id]?.comps ?? [], error: (e as Error).message } }));
    }
  }

  async function check(
    imgs: ResizedImage[] = images,
    txt: string = text,
    imgUrl: string | null = remoteImage,
    knownPrice: number | null = parseFloat(asking) > 0 ? parseFloat(asking) : null,
  ) {
    setError(null);
    if (imgs.length === 0 && !imgUrl && !txt.trim()) return setError("Add a screenshot or paste the listing text.");
    setPhase("identifying");
    try {
      const data = await postJson<Identified>("/api/identify", {
        images: [...imgs.map(({ media_type, data }) => ({ media_type, data })), ...(imgUrl ? [{ url: imgUrl }] : [])],
        text: txt,
      });
      // Typed price wins; otherwise use the one read from the listing.
      if (!knownPrice && data.asking_price && data.asking_price > 0) setAsking(String(data.asking_price));
      if (data.needs_clarification || data.items.length === 0) {
        setUnclear(data);
        setPhase("input");
        return;
      }
      showResults(data);
    } catch (e) {
      setPhase("input");
      setError((e as Error).message);
    }
  }

  function showResults(data: Identified) {
    setUnclear(null);
    setIdentified(data);
    setItems(data.items);
    setComps({});
    setShipping({});
    setMessage(null);
    setPhase("results");
    // Look up comps for every item in parallel.
    data.items.forEach((it) => loadComps(it));
  }

  function reset() {
    setPhase("input");
    setImages([]);
    setText("");
    setAsking("");
    setRemoteImage(null);
    setIdentified(null);
    setUnclear(null);
    setItems([]);
    setComps({});
    setError(null);
    window.scrollTo({ top: 0 });
  }

  const askingNum = parseFloat(asking) || 0;
  const estimates = useMemo(
    () => items.map((it) => estimateItem(it, comps[it.id]?.comps ?? [], settings, shipping[it.id])),
    [items, comps, settings, shipping],
  );
  const result = useMemo(() => evaluateDeal(items, estimates, askingNum, settings), [items, estimates, askingNum, settings]);
  const anyLoading = items.some((it) => comps[it.id]?.status === "loading");

  // Keep the offer message in sync with the target offer unless the user edited it.
  const autoMessage = result.targetOffer !== null ? offerMessage(items, result.targetOffer) : null;
  const shownMessage = message ?? autoMessage;

  if (phase !== "results") {
    return (
      <div className="space-y-4">
        <ModeToggle />
        <div>
          <h1 className="text-2xl font-bold">Check a deal</h1>
          <p className="text-sm text-stone-600">Add or paste one screenshot of any Marketplace listing. FlipSeak reads the item and price and checks real sold prices. No typing needed.</p>
        </div>

        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="grid grid-cols-4 gap-2">
            {images.map((img, i) => (
              <div key={i} className="relative aspect-[3/4] overflow-hidden rounded-lg bg-stone-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.preview} alt={`Screenshot ${i + 1}`} className="h-full w-full object-cover" />
                <button
                  onClick={() => setImages(images.filter((_, j) => j !== i))}
                  className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
                  aria-label="Remove screenshot"
                >
                  ✕
                </button>
              </div>
            ))}
            {remoteImage && (
              <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-stone-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={remoteImage} alt="Listing photo" className="h-full w-full object-cover" />
                <button
                  onClick={() => setRemoteImage(null)}
                  className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
                  aria-label="Remove photo"
                >
                  ✕
                </button>
              </div>
            )}
            {images.length < 4 && (
              <button
                onClick={() => fileInput.current?.click()}
                className="flex aspect-[3/4] flex-col items-center justify-center rounded-lg border-2 border-dashed border-stone-300 text-stone-500"
              >
                <span className="text-2xl">+</span>
                <span className="text-xs">Screenshot</span>
              </button>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            placeholder={unclear ? "Type what you know, e.g. \"TaylorMade r7 Draw driver, 9.5°, stiff, asking $60\"" : "Optional: paste the listing text or add details"}
            className="w-full rounded-lg border border-stone-300 p-3"
          />

          <label className="flex items-center gap-2 rounded-lg border border-stone-300 px-3 py-2 focus-within:border-emerald-500">
            <span className="text-stone-500">Asking $</span>
            <input
              inputMode="decimal"
              value={asking}
              onChange={(e) => setAsking(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="read from screenshot"
              className="w-full bg-transparent text-lg font-semibold outline-none"
            />
          </label>
        </section>

        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {unclear && phase !== "identifying" && (
          <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Need a better look before checking prices</p>
            <p>{unclear.clarify_reason || "I couldn't tell exactly what this is from the screenshot."}</p>
            {unclear.items.length > 0 && (
              <p className="text-xs text-amber-800">My best guess: {unclear.items.map((i) => i.label).join(", ")}</p>
            )}
            <p className="text-xs text-amber-800">Add a clearer screenshot or type the details in the box above, then tap Check again. Nothing has been searched yet, so this costs almost nothing.</p>
          </div>
        )}

        <button
          onClick={() => check()}
          disabled={phase === "identifying"}
          className="w-full rounded-xl bg-emerald-600 py-4 text-lg font-bold text-white shadow-sm disabled:opacity-60"
        >
          {phase === "identifying" ? "Identifying…" : unclear ? "Check again" : "Check this deal"}
        </button>
        {unclear && unclear.items.length > 0 && phase !== "identifying" && (
          <button onClick={() => showResults(unclear)} className="w-full text-sm font-medium text-stone-600 underline">
            Use my best guess anyway
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ModeToggle />
      <div className="flex items-center justify-between">
        <button onClick={reset} className="text-sm font-medium text-emerald-700">← New check</button>
        <label className="flex items-center gap-1 text-sm">
          Asking $
          <input
            inputMode="decimal"
            value={asking}
            onChange={(e) => setAsking(e.target.value.replace(/[^0-9.]/g, ""))}
            className="w-20 rounded border border-stone-300 px-2 py-1 font-semibold"
          />
        </label>
      </div>

      {anyLoading ? (
        <div className="animate-pulse rounded-2xl bg-white p-6 text-center text-stone-500 shadow-sm">Finding sold comps…</div>
      ) : askingNum <= 0 ? (
        <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 shadow-sm">
          Couldn&apos;t read the asking price from the listing. Type it in the <b>Asking $</b> box above to get the verdict.
        </div>
      ) : (
        <>
          {mode === "personal" ? (
            <PriceCard typical={result.totalResale} asking={askingNum} compCount={estimates.reduce((a, e) => a + e.compCount, 0)} settings={settings} />
          ) : (
            <VerdictCard result={result} message={shownMessage} onMessageChange={setMessage} />
          )}
          {items.length > 0 && (
            <SaveToLog
              key={identified?.listing_summary}
              items={items}
              comps={Object.fromEntries(items.map((it) => [it.id, comps[it.id]?.comps ?? []]))}
              result={result}
            />
          )}
        </>
      )}

      {identified && (
        <div className="space-y-1 text-sm text-stone-600">
          <p>
            {identified.is_bundle && <span className="mr-1 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">BUNDLE · {items.length} items</span>}
            {identified.listing_summary}
          </p>
          {identified.warnings.map((w) => (
            <p key={w} className="text-amber-700">⚠ {w}</p>
          ))}
        </div>
      )}

      {items.map((item, i) => (
        <ItemCard
          key={item.id}
          item={item}
          comps={comps[item.id] ?? { status: "idle", comps: [] }}
          estimate={estimates[i]}
          shippingOverride={shipping[item.id]}
          onItemChange={(updated) => setItems(items.map((it) => (it.id === updated.id ? updated : it)))}
          onCompsChange={(list) => setComps({ ...comps, [item.id]: { ...comps[item.id], status: "done", comps: list } })}
          onShippingChange={(n) => setShipping({ ...shipping, [item.id]: n })}
          onResearch={() => loadComps(item, true)}
          onRemove={() => setItems(items.filter((it) => it.id !== item.id))}
        />
      ))}

      <button
        onClick={() => {
          const it: Item = {
            id: crypto.randomUUID(), label: "New item", item_type: "item", size_tier: "medium", brand: null, model: null, year: null,
            attributes: [], condition: null, uncertain_fields: [], notes: null, search_query: "",
          };
          setItems([...items, it]);
          setComps({ ...comps, [it.id]: { status: "done", comps: [] } });
        }}
        className="w-full rounded-xl border-2 border-dashed border-stone-300 py-3 text-sm font-medium text-stone-600"
      >
        + Add an item the AI missed
      </button>
    </div>
  );
}
