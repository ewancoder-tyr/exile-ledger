# Research: hypotheses, unverified claims, deliverables

Discovery was done on 2026-12-03 from guides, forums, trackers and blogs. Many economy
articles come from RMT/boosting shops; they contradict each other and, where checked, the
data. Everything in the claims table is to be re-derived from the backfill and then
replaced with the measured value.

## Unverified dated claims

| League | When | Claim | Source quality |
|---|---|---|---|
| 0.1 EA | ~2024-12-31 | Div ≈ 85 Ex | forum |
| 0.1 EA | Jan–Feb 2025 | Div ~100 → ~250 → ~305 Ex | forum |
| 0.1 EA | before 0.2 | 1 Div ≈ 50 Chaos ≈ 550 Ex | guide |
| 0.3 | wk 1 → wk 2 → plateau | Div 55 → ~280 → ~650 Ex | blog |
| 0.4 | Dec 2025 | Exploit flooded Divines; Fracturing Orb 7.6 Div → parity → 3.5 Div | shop blog, low |
| 0.5 | Jul 2026 | Mirror ≈ 4,850 Div; Lock ≈ 1,150–1,325 Div; Omen of Light ≈ 13 Div; Whittling ≈ 10 Div; Abyssal Echoes ≈ 0.25 Div and falling | tracker-derived |
| 0.5 | 2026-08-27 | Div ≈ 354 Ex ≈ 10.7 Chaos | shop blog |
| 0.5 | ~2026-12 | Lock ≈ 2,100–2,240 Div | tracker-derived |
| Forbidden Rites | 09-05 → 09-09 → 09-10 → 10-05 | Div 65 → ~180 → ~270 → ~740 Ex; Mirror 5,316 Div; ~68 Ex per Chaos in Oct | shop blog |
| 0.3/0.4 era | one week | Hinekora's Lock ~45 Div → ~95 Div | guide anecdote |

Already contradicted by data: on 2026-12-02 Forbidden Rites traded at about 415 Ex per
Divine, so either the 740 figure is wrong or the ratio fell by 44% in two months. Both
readings damage the "rises to the end" story below. One article's "Divine = 250–270 Chaos"
is off by more than an order of magnitude.

## Hypotheses

| # | Hypothesis | Testable with hourly CX data? |
|---|---|---|
| H1 | Exalt deflation: Div:Ex rises 5–12× over a league, mostly in weeks 1–4, then plateaus | Yes — first priority |
| H2 | Week-1 premium: many items are overpriced in week 1 and decay; "buy in week 3" is claimed to be 20–25% cheaper | Yes, per item |
| H3 | Scarce crafting sinks (Lock, Mirror, chase omens) hold value in Div; cheap consumables don't. This is the "inflation ladder" (Echoes → Whittling/Light → Lock → Mirror); only the top rungs seem to hedge | Yes, thin markets need care |
| H4 | Late-league: common items get cheaper as supply floods | Yes for CX items |
| H5 | Patches, hotfixes and exploits cause regime breaks within hours | Yes, given a hand-built event list |
| H6 | Prices differ by hour of week (one streamer: an omen at ~80 Ex off-peak vs 120–140 at peak); UTC+4 is offset from NA/EU peaks | Partly: VWAP by hour-of-week, not spreads |
| H7 | End-of-league: Div:Ex spikes as cheap currency is dumped | Yes; Forbidden Rites data suggests the opposite |
| H8 | Triangular arbitrage gaps persist | **No.** Hourly VWAPs of three pairs are not simultaneous quotes |

H8 and any spread-based claim need live order-book observation, which we do not have. They
stay as paper-trading experiments driven by what the user reads in game.

## Deliverables (`research/reports/*.md` with PNG charts)

In order. Items 1–3 are wanted before launch; the rest follow.

1. **CX semantics**: finish the VERIFY list in `data-sources.md` on the full backfill
   (VWAP-in-band rate across all hours, stock definition, band-width distribution by
   liquidity, publication delay).
2. **League boundaries** from the data; volume and active-market count by league over time.
3. **Div:Ex by league age** for every softcore league, overlaid, with HC separately.
   Summarize as a median path and a min–max envelope by league age. That envelope, not a
   fitted formula, is the prior for 1.0: six curves cannot support more.
4. Per-category value curves by league age in Div (omens, Lock, Mirror, essences, runes,
   gems, fragments). Tests H2, H3, H7.
5. Hour-of-week effects on VWAP for the top pairs, in UTC and Asia/Tbilisi. Tests H6.
6. Event study: hand-curated list of patches/hotfixes/exploits, abnormal moves over ±48 h.
   Tests H5.
7. Band-width and liquidity census by item and hour of week, plus an indicative
   triangular-cycle census with the fee model. Documents what H8 can and cannot show.
8. Buy/sell ranking evaluation: top vs bottom decile forward returns over 1/7/28 days per
   league (`analytics.md`).
9. Slow-player retrospective per league: campaign for weeks 1–3, endgame from week 4–6.
   Compare holding Ex, converting to Div on a schedule, and buying sink items.
10. Replace the claims table above with measured numbers and mark each hypothesis as held,
   failed or undecided.

## Statistical ground rules

- Sample size is the number of leagues (six at most, two of them unusual: the EA launch
  with no reset and a short event league). Report ranges across leagues, not significance.
- Align by league age (`hour − league start`), not calendar time.
- Divine itself was reportedly inflated by an exploit in 0.4. Show key results in at least
  two numeraires (Div and Ex, or Div and Chaos) before believing them.
- Low-volume hours are noise. Weight by volume and carry a confidence value with every
  derived price.

## Changelog

- 2026-12-03 — initial spec from discovery session.
- 2026-12-03 — spec reviewed and split into CLAUDE.md + docs/. CX endpoint probed live:
  corrected paging (`next_change_id = H + 3600`, 404 at head, no-id call redirects),
  confirmed anchor item paths and VWAP = volume ratio, found that ratio bands are executed
  ranges rather than spreads, that private leagues appear in the stream, and that pair
  orientation is not canonical. Dropped TimescaleDB and MinIO, merged eleven projects into
  five, demoted market-making and arbitrage to experiments, chose Telegram.
- 2026-12-03 — second pass against the original draft: restored dropped details (timeline
  notes, anecdotes, Mirror index, CPI, maturity feature, ninja/text tables, all seven
  strategies, ad-hoc LLM queries, reference URLs). Added `analytics.md`: dashboard
  with buy/sell rankings and stock-market-style charts; Grafana kept for ops only.
- 2026-12-03 — front end set to Angular (SPA in `web/`, served by the .NET host).
- 2026-12-03 — implementation of phase 0 started; backfill running. First data point from
  the backfill: in the first EA week (2024-12-07..12) Div traded at only ~2–7 Ex (raw
  Divine|Exalted rows, e.g. 1295 Ex for 484 Div on 12-10 12:00Z), ~14 Ex by 12-16 and
  ~118 Ex on 2025-01-01. H1's "5–12× over a league" understates the EA rise. Canonical
  orientation rule and ninja name mapping documented in `data-sources.md`. Added lifecycle
  (deliverable 4, as a table + dashboard page) and long-term Standard analysis at Ivan's
  request (`analytics.md` §7–8).
- 2026-12-03: full backfill done (17,439 hours, 0 missing). Finding: Divine-pair fills for cheap
  items are mostly noise. Against the same hour's Ex pair, Div-pair prices agree within 3x in 93%
  of hours for items worth >= 1 Div, but only 37% for items under 0.05 Div, and ~10% of those
  hours show a fill at >= 1 Div per unit (likely mistyped ratios). Pricing now drops pairs > 3x off
  the hour's units-weighted consensus; smoothing, lifecycle phases, daily long-term prices and the
  overview movers use plain medians. Full re-derive applied. Simplified advice (overview panel,
  `Ledger.Core/Analytics/Advice.cs`) added on top of lifecycle + long-term priors; unvalidated.
- 2026-12-03: decision support for 1.0 (`docs/proposals.md`). Game-data names and groups for all
  items. Lifecycle phase values are flagged "suspect" when they rest on fewer than 24 traded hours
  or are an isolated spike/dip (×4 against both neighbours, ×8 against the only neighbour; the first
  phase is exempt because the launch premium is real). Suspect values stay visible but are left out
  of aggregates and moves: 12% of values (3,213 of 26,933), mostly late-league tails. Advice now looks
  ahead to the player's horizon (next milestone, stop day or announced league end), so an ending
  league no longer gets "hold until day 120+". Unique-item prices from poe.ninja are now snapshotted
  hourly. Correction: Mageblood does exist in PoE2 (≈145 Div, ~5,000 listings in Forbidden Rites).
- 2026-12-03: **Cross-league backtest** (`ledger backtest`, `Ledger.Core.Analytics.Backtest`, `/api/backtest`,
  rerun daily). Each of the 5 softcore leagues is predicted from the others ("loo") and from earlier ones only
  ("forward"), with the site's own rules, at phase medians in Div:
  - **Currency, day 0–3 → 7–14 (loo):** direction right 78% (83% for confident calls); 80% of outcomes
    between −67% and +203% of the predicted price; only 43% inside the other leagues' min..max.
  - **Launch buy picks:** paid off 90% of the time (median +161% after costs, worst −82%). Sell picks were
    right 88%. The forward mode agrees (picks 95%, 3 leagues).
  - **"Hold X instead of Divines":** beat Divines in 3 of 4 checks.
  - **Uniques (poe2scout asking prices):** direction right 95%, mostly because uniques fall early. 80% band
    −72%..+140%.

  Conclusion: direction is reliable early in a league, but size is not. Treat expected moves as direction
  plus rough size, never as a price target, and the min..max ranges are far too narrow. Still only 5
  leagues, and 1.0 is a fresh free-to-play launch.
- 2026-12-04: **Decide** (`analytics.md` §9): every asset on one yardstick (purchasing power to the horizon). Findings
  from the data: chase uniques lose most of their value even in Divines over a league. Headhunter (softcore, median by
  phase, Div) went 31 → 24 → 22 → 4 (Dawn of the Hunt), 51 → 47 → 10 → 3 (Rise of the Abyssal), 44 → 40 → 5 → 4 (Fate of
  the Vaal), 272 → 249 → 117 → 67 (Runes of Aldur) for days 3–7 / 14–30 / 30–60 / 60+. Mageblood peaked at weeks 2–4
  (586 Div in Runes of Aldur, 547 in Forbidden Rites) and fell to ~124–251 Div by day 60+. As a purchasing-power index by
  league age (100 at day 0–3): Divine 100 → 220 at day 14–30 → 68 at day 120+; Chaos ran above it (≈350 at day 14–60);
  Exalted fell to ≈10. These are poe2scout asking prices for uniques; Forbidden Rites' Headhunter 159 → 6 Div needs an
  artifact check.
- 2026-12-04: **Report 4, bases by league age** (`research/reports/04-poe1-bases.md`, poe.ninja PoE1 data dumps, 7
  leagues Affliction–Allflame). PoE2 has no base prices, so PoE1 is the prior. Plain ilvl 82–86 bases, in Chaos: flat to
  slightly up in weeks 1–2, then +33% by day 14–30 and +50–90% by day 30–120 from day 3–7, all 7 leagues agreeing. In
  Divines the same bases fall early (about −38% from day 0–3 to day 7–14) because the Divine triples in Chaos in the
  first days; later it is a split. Through PoE2's own Exalted (−61% in Divines from day 0–3 to day 7–14, all 5 leagues),
  a base priced in Exalted loses about half its Divine value by week 2. Decide uses a direction only where the direct and
  the Exalted route agree: wanted bases are "sell soon" early in the league and "no clear edge" later. VERIFY against
  real PoE2 base prices if a feed ever appears.
- 2026-12-04: **Data freshness**: poe.ninja recalculates PoE2 unique prices about once a day (one change in 29 hourly
  snapshots). poe2scout is now synced daily and incrementally; every source's runs are recorded in `sync_state` and shown
  on the Data health page (`data-sources.md` §3a).
- 2026-12-08: 1.0.0 patch notes read (https://pathofexile2.com/community/post/683, revision of 12-08).
  Resolved: league variants (Standard/Hardcore/SSF Conquerors of Wraeclast, EA leagues closed to
  new characters). Still open: the CX unlock act, since the notes say nothing about the CX, fees or
  currency drop rates. The "item-rarity changes" rumour shows up only as a castle-capture bonus.
  331 patch caveats entered as migration `0017` (new `market` effect for supply or demand changes,
  Russian notes); market-level effects summarised in `domain.md` "What 1.0.0 changed". Baselines:
  `data/snapshots/2026-12-08-pre-1.0.0-notes` and `…-post-1.0.0-notes`.
- 2026-12-08 — cross-checked against Exiled Exchange 2 and Scalpel (`docs/thirdparty-tools.md`). Both price
  from poe.ninja, which takes each item from its highest-volume pair. Our anchor rates took the direct Div|Ex and
  Chaos|Ex VWAPs however thin, so Chaos:Div was off poe.ninja by a median 11 % (Forbidden Rites) and 32 % (Runes of
  Aldur), and Standard's Div:Ex by 17 %. `Pricer.Rates` now fits the three anchor pairs by traded value (weighted
  least squares on log rates) with the previous hour as a 25-Div prior; after `derive --full` the gaps are 2–3 %
  (Chaos:Div) and 3–5 % (Div:Ex) in the challenge leagues, 5 % and 10 % in Standard. Softcore lifecycle priors moved
  a median 0.6 % (0.7 % of item/phase moves changed direction class, mostly Chaos). Baselines:
  `data/snapshots/2026-12-08-pre-anchor-fix` and `…-post-anchor-fix`. Drop-check thresholds that could not roll
  (crit chance ≥ 45 %, one rarity line ≥ 20 %) replaced by modifier tiers from the game data.
