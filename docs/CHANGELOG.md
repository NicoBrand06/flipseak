# Changelog

What was built, and the decisions behind it, in order. Written for the FlipSeak case study.

## 2026-12-10 — Step 1: Deal Checker

**Built**
- Next.js 16 + TypeScript app, mobile-first, deployable to Vercel.
- Screenshot upload (up to 4, resized on the phone before upload) and/or pasted text, plus asking price.
- `/api/identify`: Claude vision with structured output. It returns every item in the listing, with per-field uncertainty flags, a category, and an eBay search query.
- `/api/comps`: Claude with web search finds recent **sold** comps. Results are cached 7 days per search query (Supabase if configured, else memory).
- Verdict math in the browser: median resale, fees, shipping, net profit, ROI, return multiple, max buy price, BUY / NEGOTIATE / PASS.
- Comp overrides: tick or untick any comp, delete it, or add a manual comp with an optional link. Per-item shipping override. Edit an item's name, search or category and re-run comps. Add an item the AI missed.
- Copy-only offer message for NEGOTIATE.
- Settings screen: fee %, flat fee, shipping per category, min profit, min multiple, min offer %.
- Single-password gate (`APP_PASSWORD`) on every page and API route.
- Unit tests for the deal math (9 tests).

**Decisions** (proposed by Claude and pending Nico's confirmation, except where noted)
- Renamed FlipScout → **FlipSeak** *(Nico)*.
- **Bundles in scope** for v1 because they are a main source of underpriced deals. Bundle value = sum of the parts' resale *(Nico)*.
- **eBay only** as the selling platform *(Nico)*.
- **Supabase over SQLite**: Vercel doesn't keep files between requests *(Nico agreed)*.
- **One password, not accounts**: a personal tool; the gate protects the API budget *(Nico agreed)*.
- **"2× return" = net proceeds ÷ buy price ≥ 2**, meaning you double your money after fees and shipping.
- **NEGOTIATE only if the max buy price ≥ 70% of asking**; lower offers are rarely accepted *(Nico agreed)*.
- **Shipping categories**: one "club" rate (drivers and woods ship with the head off, so they cost about the same as an iron), plus putter, iron set, full set and other.
- **Claude Haiku 5.5 by default**, configurable with `CLAUDE_MODEL`. Cost was the main constraint.
- **Offer message from a template, not AI**: free, instant and predictable.
- **Loose-match comps are excluded from the median by default** (visible, one tap to include) so near-miss models don't skew the estimate.
- **Comp links are checked** against the URLs actually returned by web search. Links that weren't in the results get flagged "check it", not hidden.
- **Screenshots are not stored**: no storage cost, and less personal data.
- **Settings are stored on the device** (localStorage) for step 1. They move to Supabase with the Flip Log so phone and laptop match.

**Known gaps**
- Not yet tested against the live Claude API (no key in the build environment). The first real checks may need prompt tuning.
- Comp quality depends on what web search can see of eBay sold listings. The override rate metric will show how often that falls short.
