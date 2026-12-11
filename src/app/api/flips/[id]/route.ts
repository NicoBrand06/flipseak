import { z } from "zod";
import { dbError, requireDb } from "@/lib/flipsDb";
import { STATUSES } from "@/lib/flips";

const money = z.number().finite().nonnegative().nullable().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const Patch = z
  .object({
    status: z.enum(STATUSES).optional(),
    label: z.string().min(1).max(300).optional(),
    buy_price: money,
    bought_at: date,
    listed_price: money,
    listed_at: date,
    sale_price: money,
    sale_fees: money,
    sale_shipping: money,
    sold_at: date,
    notes: z.string().max(5000).nullable().optional(),
  })
  .strict();

const Id = z.uuid();

export async function GET(_req: Request, ctx: RouteContext<"/api/flips/[id]">) {
  const { id } = await ctx.params;
  if (!Id.safeParse(id).success) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const { data, error } = await requireDb().from("flips").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json({ flip: data });
  } catch (err) {
    return dbError(err);
  }
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/flips/[id]">) {
  const { id } = await ctx.params;
  if (!Id.safeParse(id).success) return Response.json({ error: "Not found" }, { status: 404 });
  const body = Patch.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid update." }, { status: 400 });
  try {
    const { data, error } = await requireDb().from("flips").update(body.data).eq("id", id).select().single();
    if (error) throw error;
    return Response.json({ flip: data });
  } catch (err) {
    return dbError(err);
  }
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/flips/[id]">) {
  const { id } = await ctx.params;
  if (!Id.safeParse(id).success) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const { error } = await requireDb().from("flips").delete().eq("id", id);
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (err) {
    return dbError(err);
  }
}
