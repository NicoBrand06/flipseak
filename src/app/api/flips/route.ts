import { z } from "zod";
import { dbError, requireDb } from "@/lib/flipsDb";
import { STATUSES } from "@/lib/flips";

export async function GET() {
  try {
    const { data, error } = await requireDb().from("flips").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ flips: data });
  } catch (err) {
    return dbError(err);
  }
}

const money = z.number().finite().nullable().optional();
const NewFlip = z.object({
  status: z.enum(STATUSES).default("watching"),
  label: z.string().min(1).max(300),
  item_type: z.string().max(100).nullable().optional(),
  items: z.array(z.record(z.string(), z.unknown())).max(50),
  comps: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  asking_price: money,
  verdict: z.string().max(20).nullable().optional(),
  est_resale: money,
  est_net_proceeds: money,
  max_buy: money,
  buy_price: money,
  bought_at: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  const body = NewFlip.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid flip data." }, { status: 400 });
  try {
    const { data, error } = await requireDb().from("flips").insert(body.data).select().single();
    if (error) throw error;
    return Response.json({ flip: data });
  } catch (err) {
    return dbError(err);
  }
}
