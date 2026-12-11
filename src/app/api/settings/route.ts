import { z } from "zod";
import { getDb } from "@/lib/db";
import { SIZES } from "@/lib/types";

// Settings live in Supabase when configured so phone and laptop match.
// Without Supabase the browser's localStorage copy is used on its own.

const n = z.number().finite().min(0).max(100000);
const SettingsSchema = z.object({
  feePct: n,
  flatFee: n,
  shipping: z.object(Object.fromEntries(SIZES.map((s) => [s, n])) as Record<(typeof SIZES)[number], typeof n>),
  minProfit: n,
  minDiscountPct: n,
  minOfferPct: n,
  dailyBudget: n.optional(),
  scanMinDiscountPct: n.optional(),
  personalMinDiscountPct: n.optional(),
});

export async function GET() {
  const db = getDb();
  if (!db) return Response.json({ settings: null, synced: false });
  const { data } = await db.from("app_settings").select("data").eq("id", 1).maybeSingle();
  return Response.json({ settings: data?.data ?? null, synced: true });
}

export async function PUT(request: Request) {
  const body = SettingsSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid settings." }, { status: 400 });
  const db = getDb();
  if (!db) return Response.json({ ok: true, synced: false });
  const { error } = await db.from("app_settings").upsert({ id: 1, data: body.data, updated_at: new Date().toISOString() });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true, synced: true });
}
