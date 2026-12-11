# FlipSeak

FlipSeak tells you, in under a minute, whether something on Facebook Marketplace (clothes, sneakers, collectibles, cards, golf gear, electronics, anything) is worth buying to resell.

Screenshot the listing, type the asking price, and FlipSeak:

1. **Identifies** every item in the listing with Claude's vision: brand, model, the specs that matter for that kind of item (size, style code, card grade, loft…), and condition. Bundles get split into parts. Anything it isn't sure about gets flagged instead of guessed.
2. **Finds recent sold prices** (eBay sold listings first) with Claude's web search. Every comp links to its source so you can check it.
3. **Does the math**: estimated resale (median of comps), eBay fees, shipping, net profit, ROI and how far under resale the price is.
4. **Gives a verdict**: **BUY**, **NEGOTIATE** (with a target offer and a message you can copy), or **PASS**.

It never logs into or scrapes Facebook, and it never sends a message for you.

> Status: step 1 of 3 (Deal Checker). Flip Log and Listing Generator are next. See [docs/PRD.md](docs/PRD.md) for scope and [docs/CHANGELOG.md](docs/CHANGELOG.md) for history.

---

## Setup (about 10 minutes)

### 1. What you need
- [Node.js](https://nodejs.org) 22 or newer (`node -v` to check)
- An **Anthropic API key**. This is separate from a Claude.ai subscription:
  1. Sign up at [console.anthropic.com](https://console.anthropic.com)
  2. Billing → add credits ($5 is plenty to start)
  3. API Keys → Create key, then copy it
- *(Optional for step 1)* A free [Supabase](https://supabase.com) project, so the comp cache survives restarts. It's required once the Flip Log lands.

### 2. Install
```bash
git clone https://github.com/NicoBrand06/flipseak.git
cd flipseak
npm install
cp .env.example .env.local
```
Open `.env.local` and paste your key after `ANTHROPIC_API_KEY=`. Set `APP_PASSWORD` too if you'll deploy. Never commit `.env.local` (git already ignores it).

### 3. Run
```bash
npm run dev
```
Open http://localhost:3000.

**Try it on your phone:** while your laptop is on the same Wi-Fi, run `npm run dev -- -H 0.0.0.0`. Then open `http://<your-laptop-ip>:3000` on your phone (on a Mac, `ipconfig getifaddr en0` shows the IP).

### 4. (Optional) Supabase
1. Create a project at supabase.com.
2. SQL Editor → paste [supabase/schema.sql](supabase/schema.sql) → Run.
3. Project Settings → API: copy the **Project URL** into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY`.
4. Restart `npm run dev`.

Without Supabase, comps are cached in memory, and the cache clears when the server restarts.

### 5. Deploy to Vercel
1. Push the repo to GitHub, then go to [vercel.com/new](https://vercel.com/new) and import it.
2. Under Environment Variables, add `ANTHROPIC_API_KEY`, `APP_PASSWORD`, and (if used) `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy. Open the URL on your phone, sign in, then use Share → Add to Home Screen.

---

## How to test step 1 (Deal Checker)

| Test | What to do | What you should see |
|---|---|---|
| Single item | Screenshot any listing (a jacket, sneakers, a driver); enter its price | One item card with the right specs (e.g. size for clothes), 3 to 8 sold comps with links, a verdict |
| Different categories | Try clothing, a trading card, and a golf club | Specs change per category; shipping box size is sensible (mailer for clothes, large box for a club) |
| Bundle | A listing with 2+ items | "BUNDLE · N items" and one card per item |
| Text only | Paste a listing description, no screenshot | Same flow |
| Uncertain specs | A blurry photo | Yellow "?" chips and a warning on the verdict |
| Override comps | Untick a comp, or add your own price | Resale and verdict update instantly |
| Negotiate | Raise the asking price until the verdict flips | NEGOTIATE with a target offer and a Copy button |
| Cache | Check the same item twice | Second time shows "cached" and is instant (no API cost) |
| Settings | Change min profit to $100, or "% under resale" to 50 | Verdicts get stricter |

Automated tests cover the deal math: `npm test`. Type check: `npm run typecheck`.

---

## How it works

```
Phone browser ──▶ /api/identify ──▶ Claude (vision, structured output) ──▶ items
             └──▶ /api/comps    ──▶ cache hit? ──▶ return
                                    └─▶ Claude + web_search ──▶ sold comps ──▶ cache 7 days
Verdict math runs in the browser (src/lib/calc.ts), so edits are instant and free.
```

| Path | What it holds |
|---|---|
| `src/lib/calc.ts` | All deal math and verdict rules (unit tested) |
| `src/lib/claude.ts` | The two Claude calls and their prompts |
| `src/lib/cache.ts` | 7-day comp cache (Supabase or memory) |
| `src/proxy.ts` | Password gate for every page and API route |
| `src/components/` | Deal Checker UI |
| `src/app/settings/` | Fees, shipping and rules (saved on this device) |

**Costs:** the default model is Claude Haiku 5.5 ($0.10 / $0.50 per million input/output tokens). Web search costs $10 per 1,000 searches, capped at 4 per item. A new single-item check costs about $0.03 to $0.06, and cached repeats cost nothing. Set `CLAUDE_MODEL=claude-sonnet-5-5` if comps look weak, at roughly 10× the token cost.

**Fees and shipping** are placeholders. Check eBay's current fees and set your own numbers on the Settings screen.
