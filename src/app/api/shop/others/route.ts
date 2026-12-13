import { z } from "zod";
import { addSpend, getSettings, spentToday } from "@/lib/agent";
import { friendlyError } from "@/lib/claude";
import { searchOtherSites } from "@/lib/otherSites";
import { canSpend } from "@/lib/scan";
import { SEARCH_SITE_IDS } from "@/lib/shop";

// Search Depop, Poshmark, Mercari, Grailed, Etsy and FB Marketplace through AI
// web search, opening each listing to confirm it's still for sale.
// Roughly $0.05-0.15 per search; counts toward the daily cap.
export const maxDuration = 300;

const Body = z.object({
  q: z.string().trim().min(2).max(200),
  sites: z.array(z.enum(SEARCH_SITE_IDS)).min(1).max(SEARCH_SITE_IDS.length),
  maxPrice: z.number().positive().optional(),
  condition: z.enum(["any", "used", "new"]).default("any"),
  exclude: z.array(z.string().max(500)).max(300).optional(),
});

/** Money held back before starting, so one search can't run far past the cap. */
const RESERVE = 0.15;

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Pick at least one site and type a search." }, { status: 400 });
  const settings = await getSettings();
  if (!canSpend(await spentToday(), RESERVE, settings.dailyBudget))
    return Response.json(
      {
        error: `Daily spending cap of $${settings.dailyBudget} reached, so other sites weren't searched. Raise it in Settings or try tomorrow.`,
        code: "over_budget",
      },
      { status: 429 },
    );
  try {
    const result = await searchOtherSites(body.data);
    if (result.cost_usd > 0) await addSpend(result.cost_usd);
    return Response.json(result);
  } catch (err) {
    const { message, status } = friendlyError(err, "Searching other sites");
    return Response.json({ error: message }, { status });
  }
}
