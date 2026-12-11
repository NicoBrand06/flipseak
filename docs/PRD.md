# FlipSeak — Product Requirements (v1)

_Owner: Nico · Status: Draft v1 · Last updated: 2026-12-10_

## 1. Problem

Flipping used items from Facebook Marketplace (clothes, sneakers, collectibles, cards, golf gear, electronics…) can be profitable, but deciding whether a listing is a deal is slow and error-prone. To check one listing today I have to:

1. Work out exactly what the item is (model, year, loft, shaft, flex, handedness) from blurry photos and vague seller text.
2. Search eBay **sold** listings (not asking prices) for comparable items, and filter out mismatches.
3. Do mental math for platform fees, shipping and my profit.
4. Decide fast, because good listings go in minutes, usually while I'm on my phone.

Mistakes are expensive: overpaying wipes out profit, and hesitating loses the deal. I also have no record of how accurate my estimates were, so I can't tell if I'm getting better.

## 2. Target user

**Primary:** me, a student reseller flipping whatever is underpriced (I started with golf gear) part-time, browsing Marketplace on my phone, with a small budget and low tolerance for tool costs.

**Later (not v1):** other small-scale resellers. v1 already works across categories, so this is mostly about accounts and onboarding.

## 3. Goals

- Turn "is this a deal?" from ~10 minutes of research into under 60 seconds on a phone.
- Base every decision on verifiable **sold** comps, with links.
- Keep a log of every flip so I can measure real profit and how accurate the estimates were.
- Keep running costs to a few cents per check.

## 4. v1 scope

### 4.1 Deal Checker (core)
- **Input:** one or more listing screenshots and/or pasted listing text, plus the asking price.
- **Identify:** Claude (vision) extracts each item: item type, brand, model, year (if knowable), the specs that matter for that kind of item (size and color for clothes; size and style code for sneakers; set, number and grade for cards; loft, flex and handedness for golf clubs), and visible condition. Each field has a confidence level, and uncertain fields are **flagged, never guessed**.
- **Bundles:** a listing can contain several items (e.g. driver + 3-wood + putter). Each item is identified and priced on its own. Bundles are often under-priced because sellers price the lot, not the parts, so they're a key deal source.
- **Comps:** Claude with web search finds recent **sold** prices (eBay sold listings first, then SidelineSwap and others), from the last 90 days. Each comp shows title, price, date, source and a link.
- **Manual override:** I can remove bad comps and add my own (price + optional link). All numbers recalculate instantly.
- **Math (per item, then totalled):**
  - Estimated resale = median of included comps
  - Selling fees = resale × fee % + flat fee per sale
  - Shipping = default for the item's category (editable per deal)
  - Net proceeds = resale − fees − shipping
  - Net profit = total net proceeds − buy price
  - ROI = net profit ÷ buy price
  - Discount = (total resale − buy price) ÷ total resale
- **Verdict:**
  - **BUY** if, at the asking price, net profit ≥ min profit (default $40) **and** the price is at least X% under estimated resale (default 35%).
  - **NEGOTIATE** if the highest offer that still meets both rules is below asking but ≥ 70% of asking (configurable). Show the target offer and a short, friendly offer message to copy.
  - **PASS** otherwise, with the reason (e.g. "would need to pay $45 or less; asking is $120").
- The app **never sends anything**. The offer message is copy-only.
- Confidence warning on the verdict when there are fewer than 3 comps or key fields are flagged.

### 4.2 Flip Log
- Save any checked deal (item details, comps, estimate, verdict, asking price).
- Statuses: watching → bought → listed → sold, or passed.
- On "bought": record actual buy price and date. On "sold": record actual sale price, fees, shipping and date.
- **Dashboard:** total profit, average ROI, average days to sell (bought → sold), and **estimate accuracy**.
- Export all flips to CSV.

### 4.3 Listing Generator (built)
- From my item photos and the stored item details: an eBay-style title (≤ 80 characters), a description, and a suggested list price (based on the comps).
- Also: item specifics, a condition line, and a tip on which photo to add when a detail can't be confirmed. Opened from a flip marked Bought or Listed. Copy-only; nothing is posted.

### 4.6 Shop page (added 2026-12-11, now the home screen)
- One place to find deals: search live listings, ranked by how far under resale each is, filtered by the same rules (% under resale, minimum profit). One tap runs a full sold-comp check.
- **Sources:** eBay through its official Browse API (instant). Depop, Poshmark, Mercari, Grailed, Etsy and FB Marketplace through AI web search (updated 2026-12-11 at Nico's request): Claude searches each ticked site, opens every candidate listing live, and only listings confirmed still for sale are shown, labeled with the site and "checked Xm ago". ~5–15¢ and 30–60s per search, counted toward the daily cap. FB results are rare (login wall); Muse covers Marketplace (4.5).
- **Trust rules for cards:** "BUY" price is what you pay; "Resells/Usually" is the estimate. Unsure estimates show no score. Every non-eBay listing was opened and seen for sale, with the time shown.
- **Not done, on purpose:** scraping other sites (against the project rule and their terms; breaks often).
- **Honest limitation:** eBay-to-eBay flips have thinner margins than Marketplace finds. The best eBay deals are usually poorly titled listings, auctions ending with few bids, and local-pickup items.

### 4.7 Two modes: Reselling and Buying for me (added 2026-12-11)
- Same "usual used price" estimate. Reselling adds fees, shipping and profit rules; Buying for me only asks "how far under the usual price is this?" (great price = 20%+ under, editable).
- Widens the audience from resellers to anyone hunting bargains, with no extra API cost.

### 4.5 Automatic deal finding (added 2026-12-11)
- Muse, Meta's agent, finds Marketplace listings and posts them to FlipSeak's API. FlipSeak itself still never scrapes or logs in.
- Cheap-first funnel: a quick scan of every listing (no web search), then a full check only for strong candidates, then BUY/NEGOTIATE saved to the Flip Log as Watching.
- Guards: a daily spending cap (default $1), never paying for the same listing twice, its own API token, and nobody ever contacts sellers automatically.
- Positioning: finding listings is becoming a commodity (platform agents). FlipSeak's value is judging deals by your rules with real sold prices, and learning from outcomes (estimate accuracy).

### 4.4 Settings (all editable, nothing hard-coded)
- Selling fee % and flat fee per sale (defaults are placeholders I should check against eBay's current rates).
- Default shipping cost by **box size**, not product category, because any kind of item can show up: **small** (mailer: clothes, cards), **medium** (shoe box), **large** (golf club, boots), **extra large** (iron set, golf bag), **local pickup** ($0).
- Min net profit ($), minimum % under resale, minimum offer as % of asking.

## 5. Out of scope for v1 (and why)

| Out of scope | Why |
|---|---|
| Scraping Facebook, logging into any site, auto-messaging sellers | Against Facebook's terms, risks my account, and a human should approve every offer. Input is my screenshots and pasted text only. |
| Selling platforms other than eBay | eBay is where I sell; one fee model keeps the math simple. Fee fields are generic, so adding more is easy later. |
| Auto-listing to eBay through its API | Needs eBay developer approval and OAuth; copy-paste is fine at my volume. |
| Multi-user accounts | It's a personal tool. One password protects the API budget. |
| Storing screenshots | Saves storage cost and complexity; only the extracted details are kept. |
| Price history charts and alerts | Nice to have; doesn't change the buy/pass decision for v1. |

## 6. Success metrics

| Metric | Definition | v1 target |
|---|---|---|
| **Estimate accuracy (north star)** | For sold flips: 1 − \|actual sale price − estimated resale\| ÷ estimated resale, averaged. Also shown: median absolute % error and % of flips within ±15%. | ≥ 85% average accuracy after 10 sold flips |
| Time to verdict | Upload to verdict on phone | < 60 seconds |
| Cost per check | Claude API spend per new deal check (cached repeats ≈ $0) | < $0.10 |
| Realised profit | Sum of net profit on sold flips | Tracked, no target |
| Average ROI | Mean of net profit ÷ buy price on sold flips | Tracked; expect roughly 50%+ at the 35%-under rule |
| Days to sell | Mean days from bought to sold | Tracked; flags slow categories |
| Override rate | % of checks where I remove or add a comp | Falling over time = comps getting better |

## 7. Key product decisions and assumptions

- **Buy rule: at least 35% under estimated resale AND at least $40 net profit** (decided 2026-12-11, replacing an earlier "2× your money" rule that was too strict). The % rule scales with the item's value; the $ floor stops cheap items from passing, because shipping is a fixed cost. Both configurable.
- **Median, not mean**, for resale estimate, so one odd sale doesn't skew it.
- **Sold prices only.** Asking prices overstate value; the model is told to reject them, and each comp must have a link so I can check.
- **Cheap model first.** Claude Haiku 5.5 for identifying items, finding comps and writing text; the model is a setting, so I can switch to Sonnet if comps are poor. Comp searches are cached for 7 days per item.
- **Supabase (Postgres) over SQLite,** because Vercel doesn't keep files between requests and I want the same log on phone and laptop.

## 8. Risks

| Risk | Mitigation |
|---|---|
| AI misidentifies an item (e.g. wrong model year, size, card variant) | Per-field confidence, flags, editable fields; comps re-run after edits. |
| Web search returns asking prices or wrong variants | Prompt requires sold status + link; I can remove comps; override rate tracked. |
| Platform fees change, and differ by category | Fees live in settings, never in code. Per-category fee rates are a future idea. |
| Counterfeits (sneakers, designer, cards) | Identification flags counterfeit risk as a warning to check in person. |
| API costs creep up | Haiku by default, cache, max searches per check, password gate. |

## 9. Future ideas

- **AI scouting agent:** a scheduled agent (or me via a Google Sheet) collects candidate listings into a sheet; FlipSeak checks each row and marks deals, so I only look at the good ones.
- Multiple selling platforms (SidelineSwap, Mercari, local resale) with per-platform fees and a "best place to sell" suggestion.
- Price trend per model and "sell now vs hold" advice.
- Learning from my own sales: weight comps by how accurate they were for past flips.
- Per-category fee rates (eBay charges different % for sneakers, cards, etc.).
- Per-piece sale tracking for bundles (sell the parts separately, attribute buy cost).
- Photo tips in the listing generator (which angles are missing).
