# FlipSeak

FlipSeak tells you, in under a minute, whether something on Facebook Marketplace (clothes, sneakers, collectibles, cards, golf gear, electronics, anything) is worth buying to resell.

Screenshot the listing, type the asking price, and FlipSeak:

1. **Identifies** every item in the listing with Claude's vision: brand, model, the specs that matter for that kind of item (size, style code, card grade, loft…), and condition. Bundles get split into parts. Anything it isn't sure about gets flagged instead of guessed.
2. **Finds recent sold prices** (eBay sold listings first) with Claude's web search. Every comp links to its source so you can check it.
3. **Does the math**: estimated resale (median of comps), eBay fees, shipping, net profit, ROI and how far under resale the price is.
4. **Gives a verdict**: **BUY**, **NEGOTIATE** (with a target offer and a message you can copy), or **PASS**.

5. **Logs your flips** (watching → bought → listed → sold, or passed) and tracks total profit, ROI, days to sell, and **estimate accuracy**: how close FlipSeak's resale estimates were to what things actually sold for.

It never logs into or scrapes Facebook, and it never sends a message for you.

> Status: all 3 steps built (Deal Checker, Flip Log, Listing Generator). See [docs/PRD.md](docs/PRD.md) for scope and [docs/CHANGELOG.md](docs/CHANGELOG.md) for history, and [docs/FEEDBACK.md](docs/FEEDBACK.md) for user feedback and what changed because of it.

---

## Setup (about 10 minutes)

### 1. What you need
- [Node.js](https://nodejs.org) 22 or newer (`node -v` to check)
- An **Anthropic API key**. This is separate from a Claude.ai subscription:
  1. Sign up at [console.anthropic.com](https://console.anthropic.com)
  2. Billing → add credits ($5 is plenty to start)
  3. API Keys → Create key, then copy it
- A free [Supabase](https://supabase.com) project, for the Flip Log, settings sync between phone and laptop, and the comp cache. The Deal Checker works without it.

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

### 4. Supabase (needed for the Flip Log)
1. Create a project at supabase.com. Under Data access, leave all three switches **on** (Data API, grant access to new tables, RLS).
2. SQL Editor → New query → paste **all** of [supabase/schema.sql](supabase/schema.sql) → Run. It's safe to run again after updates.
3. Project Settings → API: copy the **Project URL** into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY`.
4. Restart `npm run dev`.

Without Supabase, the Deal Checker still works: comps are cached in memory and settings stay in this browser. The Flip Log page will show setup steps.

### 5. Deploy to Vercel
1. Push the repo to GitHub, then go to [vercel.com/new](https://vercel.com/new) and import it.
2. Under Environment Variables, add `ANTHROPIC_API_KEY`, `APP_PASSWORD`, and (if used) `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy. Open the URL on your phone, sign in, then use Share → Add to Home Screen.

### 6. eBay search for the Shop page
The Shop page (the home screen) searches live eBay listings through eBay's official API. It's free, but you need developer keys:
1. Sign in at [developer.ebay.com](https://developer.ebay.com) with your eBay account and accept the terms.
2. **Application Keysets** → create a keyset (any name) → use the **Production** column.
3. eBay asks for a **Marketplace account deletion** endpoint before it turns the keys on:
   - Endpoint: `https://YOUR-APP.vercel.app/api/ebay/account-deletion`
   - Verification token: make one with `openssl rand -hex 20` (40 characters).
   - In Vercel, add `EBAY_VERIFICATION_TOKEN` = that same token and redeploy **before** you click Save on eBay. eBay calls the endpoint to check it.
4. Copy **App ID (Client ID)** → Vercel `EBAY_CLIENT_ID`, and **Cert ID (Client Secret)** → `EBAY_CLIENT_SECRET`. Redeploy.

Depop, Poshmark, Mercari, Grailed, Etsy and Facebook Marketplace don't offer a public search API, so the Shop page shows one-tap buttons that open the same search on those sites (pick which ones under "Filters & sites").

**If the Shop says "eBay rejected the keys":** the message includes eBay's own reason. Usual causes: the Cert ID pasted into `EBAY_CLIENT_ID` (or the Dev ID used anywhere), keys saved for Preview only instead of Production, no redeploy after saving, or the Production keyset still switched off until Marketplace Account Deletion is set up (Alerts & Notifications in the eBay developer portal). Always test on the main link (e.g. flipseak.vercel.app); `flipseak-<random>-….vercel.app` links are frozen old versions.

### 7. Automatic deal finding with Muse (optional)
Meta's Muse agent finds listings on Marketplace and sends them to FlipSeak, which decides which are worth money. Needs the Vercel deploy (Muse can't reach your laptop) and Supabase.
1. Make a long random token. In Terminal: `openssl rand -hex 24`. Copy the output.
2. In Vercel → your project → Settings → Environment Variables, add `FLIPSEAK_API_TOKEN` = that token. Redeploy.
3. Re-run [supabase/schema.sql](supabase/schema.sql) in the Supabase SQL Editor (adds the spend and "already checked" tables).
4. In Muse, send a message like this (fill in your Vercel URL), and paste the token when Muse asks for an API key in its secure prompt, not in the chat:
   > Connect to my FlipSeak API. The OpenAPI spec is at https://YOUR-APP.vercel.app/api/agent/openapi.json and it uses a bearer token. Then: search Facebook Marketplace near me for used golf clubs, sneakers, and Patagonia/North Face jackets. Send what you find to FlipSeak's scanListings in batches of up to 20 (title, price, description, link, main photo link). Tell me only the BUY and NEGOTIATE results, with the link and the max price. Never message, make offers to, or share my info with sellers.
5. In Muse's Settings, set the approval policy so it asks before any action outside FlipSeak.
6. Spending: FlipSeak's Settings → "Automatic deal finding" shows today's spend and the daily cap ($1 by default).

**How the funnel saves money:** every listing first gets a quick scan (one cheap Claude call per batch, no web search, under $0.001 per listing) that estimates resale from Claude's knowledge plus prices you've already looked up. Only listings that look at least 50% under resale (60% if the estimate is shaky) get a full check with sold comps. The full check uses the same rules as the Deal Checker. BUY/NEGOTIATE results go into your Flip Log as **Watching** with the listing link in the notes. The same listing is never paid for twice, and nothing runs past the daily cap.

---

## How to test the Shop page

| Test | What to do | What you should see |
|---|---|---|
| Search | Shop → type "fur coat" → Search | eBay listings with photo, price + shipping, auction bids/time left |
| Deal scores | Wait a few seconds | Each result gets "X% under/over" with rough resale and profit; results re-sort best first; ones meeting both your rules get a green **DEAL** badge and outline |
| Deals only | Tick **Deals only** | Only DEAL results remain |
| Filters | Filters & sites → max price, condition, Buy It Now/auctions | Results match |
| Other sites | Filters & sites → tick Depop/Poshmark/etc. (or **Select all**) → search | eBay results first; after 30–60s, listings from the other sites join the grid with a site label and "checked Xm ago". Sold listings never appear |
| Full check | Tap **Check with sold comps** on a result | The Check page opens and runs a full check using the listing's title, photo and price (incl. shipping) |
| Buying for me | Tap **Buying for me** at the top, search again | Badges compare to the usual used price; cards show "save ~$X"; Check shows GREAT / FAIR / OVERPRICED |
| Dense grid | Open the Shop on a laptop with a normal-size window | 6 listings across, about 4 rows on screen |
| Before eBay keys | Search without `EBAY_CLIENT_ID` set | A message saying eBay search isn't set up yet |

Scoring a page of 50 results costs about $0.002 to $0.005. Each search that includes other sites costs about $0.05 to $0.15 (repeating it within 10 minutes is free). Both count toward the daily cap in Settings.

## How to test step 1 (Deal Checker)

| Test | What to do | What you should see |
|---|---|---|
| One-step check | Tap **+ Screenshot** and pick one listing screenshot (or copy a screenshot and paste it on the page). Don't type anything | The check starts by itself, the asking price is filled in from the screenshot, and you get item cards, sold comps with links and a verdict |
| Bad screenshot | Use a blurry or cropped screenshot | "Need a better look" says what's unclear. Type the details or add a clearer screenshot, then tap **Check again** (or **Use my best guess anyway**) |
| No price visible | Use a screenshot that crops out the price | The results ask you to type the asking price |
| Different categories | Try clothing, a trading card, and a golf club | Specs change per category; shipping box size is sensible (mailer for clothes, large box for a club) |
| Bundle | A listing with 2+ items | "BUNDLE · N items" and one card per item |
| Text only | Paste a listing description, no screenshot | Same flow |
| Uncertain specs | A blurry photo | Yellow "?" chips and a warning on the verdict |
| Override comps | Untick a comp, or add your own price | Resale and verdict update instantly |
| Negotiate | Raise the asking price until the verdict flips | NEGOTIATE with a target offer and a Copy button |
| Cache | Check the same item twice | Second time shows "cached" and is instant (no API cost) |
| Settings | Change min profit to $100, or "% under resale" to 50 | Verdicts get stricter |

## How to test step 2 (Flip Log)

| Test | What to do | What you should see |
|---|---|---|
| Save a check | After a verdict, tap **Watching**, **I bought it** (enter what you paid) or **Passed** | "Saved to your Flip Log ✓" and a link to open it |
| Log list | Tap **Log** in the top bar | Your flips, newest first, with status pills and filter chips |
| Mark sold | Open a bought flip → tap **Sold** → enter sale price, tap "Use $X from your fee settings", enter shipping → **Save changes** | Profit, days to sell and "vs estimate" appear |
| Dashboard | Go back to the Log | Total profit, average ROI, average days to sell, money in unsold stock, and **Estimate accuracy** (after the first sale) |
| CSV | Tap **Export CSV** | A spreadsheet with every flip, including net profit, days to sell and estimate error % |
| Settings sync | Change a setting on your laptop, then open Settings on your phone | Same values (needs Supabase) |
| Delete | Open a flip → **Delete** → **Tap again to delete** | It's gone from the log |

**How estimate accuracy is calculated:** for each sold flip, error = (sale price − estimated resale) ÷ estimated resale. Accuracy = 100% − the average size of that error. The dashboard also shows the share of sales within ±15% of the estimate, and whether estimates tend to run high or low.

Automated tests cover the deal math and the dashboard metrics: `npm test`. Type check: `npm run typecheck`.

## How to test step 3 (Listing Generator)

| Test | What to do | What you should see |
|---|---|---|
| Open it | In the Log, open a flip marked **Bought** or **Listed** | A "Write the eBay listing" box with a suggested list price |
| Price | Look at the green box | List price about 10% above the sold median (ends in .99) and the lowest offer worth taking. Tap **Use this as my list price** to fill the List price field, then **Save changes** |
| Write it | Optionally add up to 4 of your own photos and a note (flaws, what's included), then tap **Write listing** | A title with a counter (max 80), condition, item specifics, a description, and a photo tip if something can't be confirmed |
| Edit and copy | Edit any text, then tap **Copy title**, **Copy description** or **Copy everything** | Paste into the eBay app. FlipSeak never posts anything |
| Kept | Leave and reopen the flip | The listing is still there (stored on that device). **Start over** writes a new one |
| Bundle | Open a bundle flip | A menu to pick which piece to list |

Each listing costs well under a cent (Haiku, no web search). Photos add a little.

## How to test automatic deal finding

Replace `URL` with your Vercel address and `TOKEN` with your `FLIPSEAK_API_TOKEN`:
```bash
curl -s -X POST URL/api/agent/scan -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"listings":[{"title":"TaylorMade Stealth 2 driver 10.5 stiff","price":60},{"title":"Nike hoodie size L","price":25}]}'
```
| Test | What you should see |
|---|---|
| Run the command above | One result per listing: `checked` (with verdict, max buy, offer) or `skipped` (with the quick estimate and why) |
| Run it again | `duplicate` for both, and no extra spend |
| No or wrong token | `401 Wrong or missing API token` |
| Settings page | "Spent today: $0.0X of $1.00" |
| Flip Log | Any BUY/NEGOTIATE appears as Watching, with "Found by Muse" in its notes |
| Set the daily cap to $0.05 and send a new strong listing | `over_budget`, and it isn't marked as checked, so it can be sent again tomorrow |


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
| `src/lib/claude.ts` | The three Claude calls (identify, comps, listing) and their prompts |
| `src/lib/cache.ts` | 7-day comp cache (Supabase or memory) |
| `src/proxy.ts` | Password gate for every page and API route |
| `src/components/` | Deal Checker UI |
| `src/app/settings/` | Fees, shipping and rules (synced through Supabase when configured) |
| `src/lib/flips.ts` | Flip Log types, dashboard metrics, CSV export (unit tested) |
| `src/app/log/`, `src/app/api/flips/` | Flip Log pages and API |
| `src/lib/listing.ts`, `src/components/ListingWriter.tsx`, `src/app/api/listing/` | Listing Generator: price suggestion and title limit (unit tested), UI, API |
| `src/lib/scan.ts`, `src/lib/agent.ts`, `src/app/api/agent/` | Automatic deal finding: funnel rules (unit tested), budget, dedupe, Muse API |
| `src/lib/ebay.ts`, `src/lib/shop.ts`, `src/components/Shop.tsx`, `src/app/api/shop/`, `src/app/api/ebay/` | Shop page: eBay Browse API, deal score (unit tested), other-site links, eBay account-deletion endpoint |
| `supabase/schema.sql` | Database tables |

**Costs:** the default model is Claude Haiku 5.5 ($0.10 / $0.50 per million input/output tokens). Web search costs $10 per 1,000 searches, capped at 5 per item. A new single-item check costs about $0.03 to $0.06, and cached repeats cost nothing. Set `CLAUDE_MODEL=claude-sonnet-5-5` if comps look weak, at roughly 10× the token cost.

**Fees and shipping** are placeholders. Check eBay's current fees and set your own numbers on the Settings screen.
