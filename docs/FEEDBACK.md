# User feedback log

Every piece of feedback from real use, what it told us, and what changed. The user is Nico, the builder and only user so far. This is the "user research" half of the case study; [CHANGELOG.md](CHANGELOG.md) is the "what we built and why" half.

| Date | What happened / what Nico said | What it told us | What changed |
|---|---|---|---|
| 2026-12-10 | First run: "Identification failed: Could not resolve authentication method" | Setup errors were developer-speak; a first-time user can't act on them | Plain-English error messages that say which line to fix in `.env.local` |
| 2026-12-10 | Rare L.A.B. putter returned zero comps | A 90-day window is too narrow for rare or premium items | Comp search widens to 12 months, looser matching; older sales start unticked |
| 2026-12-10 | "I don't know what I'm really looking at… why does it say pass, net profit $24… when I'd need to pay 162 or less when it's 300" | The results screen showed numbers without saying what they meant or which rule failed | Plain-language verdicts, an explainer above comps, green/red stats tied to each rule |
| 2026-12-10 | "Not necessarily 2× money… how about a percentage under what it's worth" | The return-multiple rule didn't match how Nico thinks about a deal | Buy rule became "at least 35% under resale" plus $40 minimum profit |
| 2026-12-10 | "I want this to be used for more than golf clubs… clothes, collectables" | The real market is any resellable item, not one category | Generic item specs, shipping by box size, category-aware comp sources |
| 2026-12-11 | Supabase setup: Terminal `echo` commands "did nothing", couldn't find the service role key, then "Invalid API key" | Terminal-based setup is a big barrier for a non-developer; dashboards move things around | TextEdit-based instructions, tolerant URL parsing (accepts the `/rest/v1/` URL) |
| 2026-12-11 | Anthropic key rejected after editing `.env.local`; a key had been pasted on a line with no name | Hand-editing secrets is error-prone | App trims stray spaces/quotes around the key; README shows the exact 4-line file |
| 2026-12-11 | "It's struggling to find comps, which I find hard to believe" (TaylorMade r7 set) | Web search can't see most eBay sold listings, and specific queries gave up too early | "See eBay sold ↗" button per item, step-by-step broader searches, price guides as an unticked last resort |
| 2026-12-11 | "Checking each listing with screenshot, price and description takes longer than looking yourself. Make it so you just paste the URL" | **Key insight: if a check is slower than eyeballing it, the tool loses.** Time per check is the metric that matters, not just accuracy | One screenshot, no typing: the price is read from the image and the check starts automatically. Pasting a Marketplace URL was not built (see decision below) |
| 2026-12-11 | "I don't want it to make assumptions based on a poorly taken screenshot… ask for a better one or let me type so it can clarify" | Speed only helps if the answer is trustworthy. A confident wrong identification is worse than a 10-second pause | Poor or unclear screenshots now pause before any paid search, explain what's unclear, and ask for a better screenshot or typed details. "Use my best guess anyway" is still one tap |
| 2026-12-11 | "I wanna automate this so it's just finding me good deals… thinking of using Muse… won't it cost too much?" then "what was the whole point of me making FlipSeak" | Finding listings is becoming free (Meta's own agent does it). The defensible value is judging deals and learning from outcomes. Cost per *good deal found* matters more than cost per search | FlipSeak repositioned as the decision layer: Muse sends listings to a FlipSeak API; a cheap quick scan filters, full checks only for strong candidates, $1/day cap (Nico's pick; $0.25 was suggested) |
| 2026-12-11 | Live test with his girlfriend: fur coat comps took over a minute and found none. "It simply takes too long to find something on these sites, then go to FlipSeak and screenshot it… I want a shopping page… results compiled from all relevant sites… filtered by the settings… atm FlipSeak is pretty useless" | **The real job is finding deals, not checking ones you already found.** A checker that needs another app open adds steps instead of removing them. Also: comp sources were too eBay-centric for vintage and luxury clothing | Shop page became the home screen: live eBay search, AI deal scores, filtered and ranked by his rules, one-tap full check, one-tap searches on other sites. Comp sources widened (Poshmark, Etsy, TheRealReal, Vestiaire, 1stDibs, auctions) |
| 2026-12-11 | "It should also be for people looking for good deals to buy stuff for themselves, not just reselling… a checker on top like y/n reselling" | Same core engine (what does this usually sell for?), bigger audience. Bargain hunters care about the price vs typical, not profit after fees | **Reselling / Buying for me** toggle on Shop and Check. "Buying for me" ranks by % under the usual used price, shows "save ~$X" and a GREAT/FAIR/OVERPRICED card with a "great price at" target (20%+ under by default, editable) |
| 2026-12-11 | "I want the format so you can go through a lot of stuff at once… compact each listing… ~6 across and 4-6 down, like 24 listings on one screen" | Speed of scanning is the job: users compare many listings at a glance, so density beats detail | Compact grid: 6 columns on a laptop (2 on a phone), 24 listings visible on a 1440×900 window. Each card shows total price, % under/over badge, estimated profit (or savings), resale estimate, shipping, auction bids/time left |
| 2026-12-11 | "I want to see results from all those sites, FB, depop, etc. Right now I click a link that takes me to Depop and searches fur coat, which is useless… checkbox which sites, or select all, to compile good deals onto one interface" | **Link-outs don't count as "one place".** If the user still has to open five tabs, FlipSeak hasn't removed any work. Willing to pay per search for it | Shop now pulls real listings from Depop, Poshmark, Mercari, Grailed, Etsy (and FB where visible) into the same grid as eBay, with site checkboxes and Select all. "Also on" link buttons removed |
| 2026-12-11 | "I don't want there to be a chance that my stuff is sold already" | Stale results destroy trust faster than missing results. Freshness is a feature, not a detail | Every non-eBay listing is opened and confirmed for sale (fresh, not cached) before it's shown; sold, pending or unconfirmed ones are dropped. Each card shows "checked Xm ago". Costs ~10¢ per search instead of ~5¢ |
| 2026-12-11 | "By 10 searches a day you mean only 10 listings per day?" | Cost limits need to be explained in user terms (searches and listings), not dollars | Explained: ~10 typed searches/day on a $1 cap, each returning up to 50 eBay + ~5–10 other-site listings; repeats within 10 minutes are free |

## Decision: screenshot instead of a pasted Marketplace URL

- **Ask:** paste a Facebook Marketplace link and let FlipSeak do the rest.
- **Why not (for now):** fetching the page means scraping Facebook, which breaks the project's own rule and Facebook's terms. The pages usually need a login, so it would often fail anyway.
- **Status:** Nico agreed (2026-12-11), on the condition that bad screenshots don't lead to guesses (row above).
- **What we did instead:** removed every typing step from the screenshot flow. Add or paste one screenshot and the check runs by itself, so it's about as fast as pasting a link.
- **What to measure next:** seconds from opening the app to seeing a verdict, and how often the price is read correctly from the screenshot.

## Decision: daily cap for automatic finding

- **Claude suggested $0.25/day; Nico chose $1/day.** The cap is a ceiling, not a target. Expected real spend is about $0.15 to $0.30/day, because most listings stop at the quick scan.
- **Trade-off:** at $1/day the $5 credit could last 5 days in the worst case. It's editable in Settings.
- **What to measure:** cost per BUY/NEGOTIATE found, and how many found deals Nico actually buys. That shows whether the funnel's 50% quick-scan bar is too strict or too loose.

## Decision: where Shop listings come from

- **Options weighed:** (1) eBay's official API, with links out to the other sites; (2) AI web search across all sites; (3) scraping every site.
- **Recommended (1):** it's the only legal, fast, live source. eBay is the only one of these marketplaces with a public search API. (2) takes about a minute and 5 to 10 cents per search, and shows listings that may already be gone. (3) breaks the project's no-scraping rule and those sites' terms, and breaks whenever a site changes.
- **Status:** built (1) while waiting for Nico's pick on the decision card.
- **What to measure:** deals per search, and how many quick "DEAL" badges survive a full sold-comp check (quick-estimate precision).

## Decision: AI web search for sites without an API

- **Ask:** one grid with listings from every site, chosen by checkbox (2026-12-11).
- **Options offered:** AI web search per site (recommended), Etsy official API plus AI search, or keep links only. Scraping was ruled out (project rule, sites' terms, breaks often).
- **Nico chose:** AI web search per site, then added "no chance it's already sold".
- **How it works:** Claude searches the web limited to the ticked sites, opens each candidate listing page (live, not cached), and reports only pages that read as still for sale. FlipSeak then double-checks in code that every listing it shows was actually opened, is an item page on a ticked site, and has a price. No logins; FB Marketplace mostly needs one, so few FB results appear.
- **Cost and speed:** ~5–15¢ and 30–60 seconds per search, counted toward the daily cap; same search within 10 minutes is free. eBay results show instantly while the others load.
- **What to measure:** share of shown listings that are actually still available when clicked, listings per search, cost per deal found.
