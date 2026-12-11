"use client";
import { useRef, useState } from "react";
import { usd } from "@/lib/format";
import { resizeImage, type ResizedImage } from "@/lib/image";
import { listingAsText, suggestPrice, TITLE_MAX, type Listing } from "@/lib/listing";
import type { Comp, Item } from "@/lib/types";

interface Saved extends Listing {
  photo_notes: string | null;
}

// Listings are kept on this device only (no database change needed), so
// reopening a flip doesn't cost another API call.
const storageKey = (flipId: string, itemId: string) => `flipseak.listing.${flipId}.${itemId}`;
function loadSaved(flipId: string, itemId: string): Saved | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(flipId, itemId));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

export function ListingWriter({
  flipId,
  items,
  comps,
  onUseListPrice,
}: {
  flipId: string;
  items: Item[];
  comps: Record<string, Comp[]>;
  onUseListPrice: (price: number) => void;
}) {
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const item = items.find((i) => i.id === itemId) ?? items[0];
  if (!item) return null;
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div>
        <div className="text-sm font-semibold">Write the eBay listing</div>
        <p className="text-xs text-stone-500">
          Title (80 characters max), item specifics, description and a list price from your sold comps. Nothing is posted for you.
        </p>
      </div>
      {items.length > 1 && (
        <select value={item.id} onChange={(e) => setItemId(e.target.value)} className="w-full rounded-lg border border-stone-300 p-2 text-sm">
          {items.map((it) => (
            <option key={it.id} value={it.id}>{it.label}</option>
          ))}
        </select>
      )}
      {/* key resets the form when switching items in a bundle */}
      <ItemListing key={item.id} flipId={flipId} item={item} comps={comps[item.id] ?? []} onUseListPrice={onUseListPrice} />
    </section>
  );
}

function ItemListing({
  flipId,
  item,
  comps,
  onUseListPrice,
}: {
  flipId: string;
  item: Item;
  comps: Comp[];
  onUseListPrice: (price: number) => void;
}) {
  const [listing, setListing] = useState<Saved | null>(() => loadSaved(flipId, item.id));
  const [photos, setPhotos] = useState<ResizedImage[]>([]);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const price = suggestPrice(comps);

  function update(next: Saved) {
    setListing(next);
    try {
      localStorage.setItem(storageKey(flipId, item.id), JSON.stringify(next));
    } catch {
      /* storage full or blocked: the listing still shows */
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    try {
      const resized = await Promise.all(Array.from(files).slice(0, 4 - photos.length).map((f) => resizeImage(f)));
      setPhotos((p) => [...p, ...resized]);
    } catch {
      setError("Couldn't read that photo. Try a JPEG or PNG.");
    }
  }

  async function generate() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/listing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item, notes, images: photos.map(({ media_type, data }) => ({ media_type, data })) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't write the listing.");
      update(d as Saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't write the listing.");
    } finally {
      setLoading(false);
    }
  }

  async function copy(what: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="space-y-3">
      {/* Price comes from the saved comps (math, not AI) */}
      <div className="rounded-xl bg-emerald-50 p-3 text-sm">
        {price ? (
          <>
            <div className="flex items-baseline justify-between">
              <span className="text-stone-600">Suggested list price</span>
              <span className="text-xl font-bold text-emerald-800">{usd(price.listPrice, 2)}</span>
            </div>
            <p className="mt-1 text-xs text-stone-600">
              About 10% over the sold median of {usd(price.acceptAtLeast)} ({price.basedOn} comp{price.basedOn === 1 ? "" : "s"}), so you have room for offers. Accepting
              anything around {usd(price.acceptAtLeast)} or more matches your estimate.
            </p>
            <button onClick={() => onUseListPrice(price.listPrice)} className="mt-1 text-xs font-medium text-emerald-700 underline">
              Use this as my list price
            </button>
          </>
        ) : (
          <p className="text-stone-600">No sold comps were saved for this item, so there&apos;s no price suggestion. Check eBay sold listings before pricing.</p>
        )}
      </div>

      {!listing && (
        <>
          <div>
            <div className="mb-1 text-xs text-stone-500">Your own photos of the item (optional, makes the listing more accurate)</div>
            <div className="grid grid-cols-4 gap-2">
              {photos.map((p, i) => (
                <div key={i} className="relative aspect-square overflow-hidden rounded-lg bg-stone-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                  <button
                    onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                    className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white"
                    aria-label="Remove photo"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {photos.length < 4 && (
                <button
                  onClick={() => fileInput.current?.click()}
                  className="flex aspect-square flex-col items-center justify-center rounded-lg border-2 border-dashed border-stone-300 text-stone-500"
                >
                  <span className="text-xl">+</span>
                  <span className="text-xs">Photo</span>
                </button>
              )}
            </div>
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Anything to mention: flaws, what's included, size checked on the tag…"
            className="w-full rounded-lg border border-stone-300 p-2 text-sm"
          />
          <button onClick={generate} disabled={loading} className="w-full rounded-xl bg-emerald-600 py-3 font-semibold text-white disabled:bg-stone-300">
            {loading ? "Writing…" : "Write listing"}
          </button>
        </>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}

      {listing && (
        <div className="space-y-3">
          <label className="block">
            <div className="flex justify-between text-xs text-stone-500">
              <span>Title</span>
              <span className={listing.title.length > TITLE_MAX ? "font-semibold text-red-600" : ""}>
                {listing.title.length}/{TITLE_MAX}
              </span>
            </div>
            <textarea
              value={listing.title}
              onChange={(e) => update({ ...listing, title: e.target.value.replace(/\n/g, " ") })}
              rows={3}
              className="w-full rounded-lg border border-stone-300 p-2 text-sm font-medium"
            />
            <CopyBtn label="Copy title" done={copied === "title"} onClick={() => copy("title", listing.title)} />
          </label>

          <div className="text-sm">
            <div className="text-xs text-stone-500">Condition</div>
            <input
              value={listing.condition}
              onChange={(e) => update({ ...listing, condition: e.target.value })}
              className="w-full rounded-lg border border-stone-300 p-2 text-sm"
            />
          </div>

          {listing.specifics.length > 0 && (
            <div>
              <div className="text-xs text-stone-500">Item specifics (fill these into eBay&apos;s boxes)</div>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-stone-50 p-2 text-sm">
                {listing.specifics.map((s, i) => (
                  <div key={i} className="contents">
                    <dt className="text-stone-500">{s.name}</dt>
                    <dd className="font-medium">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          <label className="block">
            <div className="text-xs text-stone-500">Description</div>
            <textarea
              value={listing.description}
              onChange={(e) => update({ ...listing, description: e.target.value })}
              rows={8}
              className="w-full rounded-lg border border-stone-300 p-2 text-sm"
            />
            <CopyBtn label="Copy description" done={copied === "desc"} onClick={() => copy("desc", listing.description)} />
          </label>

          {listing.photo_notes && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">📷 {listing.photo_notes}</p>}

          <div className="flex gap-2">
            <button
              onClick={() => copy("all", listingAsText(listing, price?.listPrice ?? null))}
              className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white"
            >
              {copied === "all" ? "Copied ✓" : "Copy everything"}
            </button>
            <button
              onClick={() => {
                setListing(null);
                localStorage.removeItem(storageKey(flipId, item.id));
              }}
              className="rounded-xl bg-white px-3 text-sm font-medium text-stone-600 shadow-sm ring-1 ring-stone-200"
            >
              Start over
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CopyBtn({ label, done, onClick }: { label: string; done: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-1 text-xs font-medium text-emerald-700 underline">
      {done ? "Copied ✓" : label}
    </button>
  );
}
