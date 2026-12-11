import { z } from "zod";
import { getCachedComps, setCachedComps } from "@/lib/cache";
import { friendlyError, findSoldComps } from "@/lib/claude";
import type { Item } from "@/lib/types";

const Body = z.object({
  item: z.looseObject({ label: z.string(), search_query: z.string().min(2) }),
  refresh: z.boolean().optional(),
});

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Missing item or search query." }, { status: 400 });
  const item = body.data.item as unknown as Item;

  if (!body.data.refresh) {
    const cached = await getCachedComps(item.search_query);
    if (cached) return Response.json({ comps: cached.comps, cached: true, cachedAt: cached.at, notes: null, searches: 0 });
  }

  try {
    const { comps, notes, searches } = await findSoldComps(item);
    if (comps.length > 0) await setCachedComps(item.search_query, comps);
    return Response.json({ comps, cached: false, notes, searches });
  } catch (err) {
    const { message, status } = friendlyError(err, "Comp search");
    return Response.json({ error: message }, { status });
  }
}
