import { z } from "zod";
import { EbayNotConfigured, searchEbay } from "@/lib/ebay";

const Query = z.object({
  q: z.string().trim().min(2).max(200),
  maxPrice: z.coerce.number().positive().optional(),
  condition: z.enum(["any", "used", "new"]).default("any"),
  format: z.enum(["all", "buy_it_now", "auction"]).default("all"),
  sort: z.enum(["best", "price", "newest", "ending"]).default("best"),
});

export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const q = Query.safeParse(params);
  if (!q.success) return Response.json({ error: "Type what you're looking for." }, { status: 400 });
  try {
    const listings = await searchEbay({ ...q.data, limit: 50 });
    return Response.json({ listings });
  } catch (err) {
    if (err instanceof EbayNotConfigured) return Response.json({ error: err.message, code: "no_ebay" }, { status: 503 });
    return Response.json({ error: err instanceof Error ? err.message : "eBay search failed." }, { status: 502 });
  }
}
