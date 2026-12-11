import { getSettings, spentToday } from "@/lib/agent";

export async function GET() {
  const [settings, spent] = await Promise.all([getSettings(), spentToday()]);
  return Response.json({
    spent_today: Math.round(spent * 10000) / 10000,
    budget: settings.dailyBudget,
    remaining: Math.max(0, Math.round((settings.dailyBudget - spent) * 10000) / 10000),
    full_check_bar_pct: settings.scanMinDiscountPct,
  });
}
