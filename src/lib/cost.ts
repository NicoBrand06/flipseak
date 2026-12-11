// What each Claude call costs, from the token counts the API returns.
// Prices are USD per million tokens (Claude API list prices, Dec 2026).
// Update here if Anthropic changes prices.

const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};
const WEB_SEARCH_USD = 0.01; // $10 per 1,000 searches

export interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

export function usageCost(model: string, u: UsageLike): number {
  // Unknown model: assume Sonnet pricing so the budget errs on the safe side.
  const p = PRICES[model] ?? PRICES["claude-sonnet-5-5"];
  const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
  const tokens = (input * p.input + u.output_tokens * p.output) / 1_000_000;
  const searches = (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
  return tokens + searches;
}
