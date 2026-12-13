import { z } from "zod";
import { addSpend, getSettings, priceBook, spentToday } from "@/lib/agent";
import { friendlyError, quickEstimate } from "@/lib/claude";
import { canSpend } from "@/lib/scan";

// Quick resale estimate for a page of shop results: one cheap Claude call per
// 25 listings, no web search (about $0.001-0.003 per page).

const Body = z.object({
  listings: z.array(z.object({ title: z.string().min(1).max(300), details: z.string().max(300).optional(), image: z.string().url().max(1000).nullish() })).min(1).max(100),
});

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send listings to score." }, { status: 400 });
  const settings = await getSettings();
  if (!canSpend(await spentToday(), 0.01, settings.dailyBudget))
    return Response.json({ error: `Daily spending cap of $${settings.dailyBudget} reached. Raise it in Settings or try tomorrow.` }, { status: 429 });

  try {
    const list = body.data.listings.map((l) => ({ title: l.title, description: l.details, image_url: l.image ?? null, price: null }));
    const batches: (typeof list)[] = [];
    for (let i = 0; i < list.length; i += 25) batches.push(list.slice(i, i + 25));
    const book = await priceBook();
    const results = await Promise.all(batches.map((b) => quickEstimate(b, book)));
    const estimates = results.flatMap((r, bi) => r.estimates.map((e) => ({ ...e, index: e.index + bi * 25 })));
    await addSpend(results.reduce((a, r) => a + r.cost_usd, 0));
    return Response.json({ estimates });
  } catch (err) {
    const { message, status } = friendlyError(err, "Scoring");
    return Response.json({ error: message }, { status });
  }
}
