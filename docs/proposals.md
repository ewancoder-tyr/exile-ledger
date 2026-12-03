# Proposals: better buy/sell/keep decisions

First written 2026-12-03 after reviewing the code, the docs and the live API output
(Forbidden Rites at day 89.6, eight days before 1.0). Revised the same day with Ivan's
answers: play window, artifact handling, loot screens, loot filters. Nothing here is built
yet. CLAUDE.md hard rules apply throughout: advise only, documented endpoints only, no RMT.

## Status (2026-12-03, end of day)

Built and deployed:
- **Findings fixed:** the horizon caps advice at the milestone, stop day or announced league end; suspect-data flags (§1.3); real names and groups from game data.
- **Player profile:** the planned 1.0 start is set to 2026-12-11 21:00 UTC. VERIFY the exact hour from GGG.
- **Pages:** Today, Settings, Stash (manual holdings, paste and parse), Loot (watch list, price check, filter download/install), Uniques, and the Market screener v2. The screener has a column chooser, saved and preset views stored in the URL, compound filters, grouping and priors to the horizon.
- **Data:** hourly poe.ninja unique snapshots and an hourly `advice_log` for later hit-rate measurement.
- **CLI:** `gamedata`, `hold`, `profile`, `league-end`, `derive --lifecycle`.

Built since (same day, later):
- **Google sign-in, per-user data:** profile, holdings, Telegram chat and push per user; market pages public.
- **PWA and Web Push:** installable, with notifications per device.
- **Telegram per user, shared groups:** each person links their own Telegram account in a chat with `/link CODE` from Settings. One group can serve several friends: commands act on the sender's own account, and each user's alerts go to every chat they linked.
- **Where to hold** (`/api/store`): Divine, Exalted and Chaos against everything, in Div, Ex, Chaos and purchasing power, after switching costs. It recommends an item only if even its worst past league beat holding Divines.
- **Links and stash import:** item links to poe2db, and an AI prompt for reading stash screenshots.
- **Deployment:** `compose.yml`, the CI workflow and `docs/deploy.md`.

Built after the goal review (2026-12-03, late):
- **Loot shows what can drop for you:** with a character level set, exchange items that only drop in the endgame or from a league mechanic are hidden (at level 20: 94 of 662 shown). Game-data drop level 1 is a placeholder for mechanic items, so `DropSources` combines it with category rules (`docs/domain.md`).
- **Launch-day prices:** until the player's league is 6 hours old, loot prices (page, price check, filter) are past leagues' typical prices at the same league day (Div ≈ 83 Ex on day 0–3), not the old league's last weeks (Div ≈ 394 Ex).
- **Filter:** tiers follow the character level (beam and sound from 0.1 Div in the campaign, 0.2 Div from level 65, 0.5 Div from 80); the cheapest tier above the threshold is quiet (label colour only); corrupted unique prices no longer tier a base.
- **Where to hold, acted on:** the store-of-value pick is a Today action and a `/brief` section; in a live league its numbers count only what is left of the usual move from the current price (`StoreOfValue.AdjustForMoveSoFar`).

Built 2026-12-04:
- **Decide page** (`/decide`, `analytics.md` §9): currency, uniques and non-unique bases in one table, one verdict each
  (buy, sell now, hold and sell later, store of value, sell when convenient, check, vendor), all measured in purchasing
  power to the horizon, with a compare chart (e.g. Divine vs Mageblood by league age). Price check uses the non-unique
  base reference for normal, magic and rare items.

Not built yet:
- **Telegram bot** (built): /brief, /hold, /level, /loot, /pc and pasted item text; each link binds one Telegram account in one chat to one site user (`telegram_link`), made with a one-time code from Settings (`/link CODE`); in a group, replies quote the command and alerts name whose they are; one push when the planned league goes live (outside 01:00–09:00 Tbilisi).
- **Loot filter base** (built): NeverSink's PoE2 filter, all 7 strictness levels, refreshed daily from its GitHub releases; auto strictness from character level (regular < 65, semi-strict < 80, strict after).
- **Not started:** Done/Skip fills, league clock, wealth bar, backtest lab, workspaces, command palette, Ask.
- **Needs data first:** `advice_eval` scoring, which needs logged picks plus time.

## 0. Findings: what is holding decision quality back today

1. **The advice horizon ignores the league's end.** Forbidden Rites ends with 1.0 on
   2026-12-11 (about day 97), yet `/advice` says "hold until day 120+". Cap the horizon at
   the end date or the player's own horizon (§1). For permanent-league players, chain the
   priors: lifecycle to the end, then `longterm_event` (league end → Standard), then
   `longterm_hold`.
2. **End-of-league tails produce fake +1000% picks.** The top buy, "Talisman Special 7"
   (+1132%), has day-120+ prices of 4.67 Div (Fate of the Vaal) and **exactly 1.000 Div**
   (Runes of Aldur): the round-Divine fill artifact from `research.md`. Six of eight buys show
   +300% or more. See §1.3 for how artifacts are treated.
3. **Names and categories.** "Soul Core Special 11", "Rune Special 10"; `Currency` lumps 305
   items; `Gem` and `Gems` are separate. Derive subcategories from paths and finish the name
   mapping.
4. **No holdings, no plan, no capital.** Every sell reads "sell if you hold it".
5. **Scores are not in Div.** Rank by expected Div gained after spread, gold fee and a
   liquidity cap, not by shrunk log returns.
6. **No track record**, and the `event` table is empty.
7. **Currency only.** CX covers currency-like items. Uniques and other gear, the things a new
   player most often vendors by mistake, are not in the data at all (§3).

## 1. Foundation

### 1.1 Player profile
Stored server-side; every screen and the Telegram bot read it.

| Setting | Values | Default |
|---|---|---|
| League | the league you play; picked from discovered leagues | the fresh 1.0 league (the challenge league if 1.0 has one next to Standard); Ivan starts from zero wealth |
| Play window | start date (auto = league start) and **milestones**: e.g. "campaign done ~day 10", "geared and mapping by week 3", "stop ~week 8" | week 3 gear-up, week 8 stop |
| Objective | `accumulate` · `preserve` · `burn` | `accumulate`; `burn` only by explicit toggle, with a banner while it is on |
| Character level | typed on the site or sent as Telegram `/level 23` (the Characters API is out of reach, §4) | — |
| Effort | actions per session, sessions per day, order slots in reserve | 3 / 1 / 3 |
| Numeraire | Div, Ex, Mirror index | Div |

**Horizon** = the earliest of the league's end, the next milestone and the stop date. For a
1–2 month player this matters most. Long-term Standard priors (years) are irrelevant past the
stop date. What counts is wealth you can actually **spend on gear** at the gear-up milestone,
so the objective rewards liquidity: an item worth 10 Div that takes a week to sell is worth
less to you than 9 Div in hand.

How the milestones change the advice:
- **Campaign (before CX unlock)**: loot advice only (§3): what to keep, what to vendor.
  Currency drops go to "keep"; no trading actions.
- **Accumulate window (unlock → gear-up)**: lifecycle-driven buys and sells whose horizon ends
  at or before the gear-up date. Convert spare Ex to Div when Div:Ex says so.
- **Gear-up milestone**: a one-time "cash-out" plan that lists what to sell over the 3–4 days
  before, so your wealth is in Div when you want to buy gear. Buying the gear itself is your
  call; the advisor only says when currency is cheapest to convert.
- **Until stop**: same accumulate rules, horizon = stop date. Optional final "liquidate or
  keep" screen if you might come back.

### 1.2 League day, automatic
League day = now − league start, computed in the API. The start comes from the league table
(CX discovery). Before the 1.0 league appears in CX data, a configured start is used
(2026-12-11, exact hour from the launch announcement). Every daily suggestion is keyed by day
number and phase, so "day 4: sell your essences now, they usually lose 40% by day 14" is
computed for you rather than chosen from a dropdown.

### 1.3 Data artifacts: shown, flagged, skipped by default
Each price and each prior gets an artifact check:
- most of a phase's volume at round Div values (1.000, 2.000, …), or the Div-pair price more
  than 3× off the Ex-pair price;
- the move appears in Div but not in Ex (the two-numeraire rule);
- a single league or a handful of hours carries the result;
- end-of-league tail with very low volume.

A flagged row keeps its place in tables, hatched and with a "suspect data" badge and the
reason. The simple screens skip it and take the next candidate ("moved on: 2 suspect rows
hidden, show"). Rankings never pick a flagged row.

### 1.4 One decision model
`Decide(profile, holdings, market, priors) → actions[]` in `Ledger.Core`, pure and tested.
Today, Telegram `/brief`, stash verdicts and screener scores all come from it.

## 2. Direction 1: simple screens that tell you what to do

1. **Today** (home): "1.0 Standard · day 6 · campaign · Div 41 Ex". 3–5 actions ranked by
   expected Div gain per action, each with limit price, quantity, valid-until, skip-if, and
   Done/Skip buttons. "Nothing to do today" is a normal answer. Same data as `/brief`.
2. **My stash**: holdings with one verdict each (Keep · Sell now · Sell by <date> · Convert),
   value now and at the horizon (median and bad case). How holdings get in: §4.
3. **Where should my wealth sit**: one Div / Ex / Chaos / other bar, now against recommended.
4. **League clock**: timeline of phases, your milestones, "you are here", and what typically
   happens next per category ("essences usually bottom by day 14"). Reminders via Telegram.
5. ~~Transition planner~~: dropped. Ivan starts 1.0 with zero wealth.
6. **Watch for these drops** (loot, simple): §3.1.
7. **Ask** (later): questions over the database in plain language; never originates a trade.

## 3. Loot: keep, sell to players, or vendor

New area, separate from currency trading. It answers "I just picked this up, what do I do
with it?". It covers currency, uniques and other gear.

### 3.1 Simple: "Watch for these drops"
- A short list grouped as **Sell to players** (worth ≥ X Div; list it in your Merchant tab
  at ~P), **Keep for later** (rises by your gear-up date), and **Vendor freely** (everything
  else; not listed).
- **Level filter for items**: shows only items that can drop at your character level + 10
  (area level and base drop level). Currency is never level-filtered: it is analysed in full,
  since you can buy anything at level 10.
- Changes by league day: the same unique can be worth 30 Div on day 3 and 2 Div on day 30.
  The list says so ("sell fast: usually halves by week 2").
- **Price check box**: press Ctrl+C on an item in game (the game copies the item's text) and
  paste it here to get keep / sell / vendor with a price. This is manual and touches nothing
  in the game.

### 3.2 Power: item economy
- Screener over uniques and other priced items: price now, change, listing count, price by
  league day in past leagues where available, drop level, slot/class, category.
- Item page: price history, past-league overlay, "best time to sell" (the day the price
  usually peaks), and similar items.
- Breakdowns: which unique categories hold value over a league, which crash after week 1, and
  which only matter in late leagues.

### 3.3 Data source (needs your OK)
- CX has no gear. poe.ninja has PoE2 unique-item economy pages (since May 2026); it says it
  estimates those prices from the official trade site. Its documented API covers "economy
  overview" endpoints for PoE2. We would poll that hourly like the currency snapshots, never
  the trade API ourselves (hard rule 2). **VERIFY** that the unique endpoints are part of the
  documented surface and what history they return. Past-league item history will be thin
  (Runes of Aldur and Forbidden Rites at most), so item lifecycle priors start weak and grow
  with 1.0 data.
- Drop levels and base types: from community game-data exports (poe2db or a RePoE-style dump
  of the game's data files), loaded as a static table per patch. **VERIFY** licence/terms.

### 3.4 Generated loot filters
A filter that shows you exactly the drops worth picking up at your level and league day, and
quietly hides the rest.
- **Base**: a popular maintained filter (NeverSink's PoE2 filter, the one FilterBlade builds).
  You choose base and strictness; we never redistribute it.
- **Our layer**: value-based rules generated from our prices, prepended to the base (filters
  are first-match): beams and sounds for "sell to players" drops, normal display for "keep",
  and progressively stricter hiding of low-value drops as your level and league day rise.
  Profiles: campaign, early maps, late maps.
- **Delivery**: download the `.filter` file into the game's filter folder
  (`Documents/My Games/Path of Exile 2`). If the game runs on the same machine as the host, the
  host can write the file there directly (a plain file write, no game interaction); the game
  picks it up when the filter is reloaded. Account sync through GGG's item-filter API would
  need an OAuth app, and registration is closed (§4). Regenerate daily, or when prices move
  a tier.
- Allowed under the ToU: filters are an official game feature, and we only write a file or call
  a documented endpoint.

## 4. Getting your holdings in

There is **no official way to read a PoE2 stash**. GGG's stash endpoints are marked PoE1 only,
and public stash tabs are PoE1 only. Tools that read your stash with a copied browser session
cookie are not something we will use. Options, in order:

1. **Quick grid** on the website: the ~25 currencies you actually hold, typed counts. Two
   minutes per session; the advisor treats holdings older than 3 days as unknown.
2. **Telegram**: `/hold divine 12 exalted 340 "omen of light" 1`, and `/fill` after a trade.
3. **Paste**: Ctrl+C items in game and paste one or many into the site (same parser as the
   price-check box).
4. ~~Characters API~~: documented and PoE2-capable (`account:characters`), but it needs an
   OAuth application, and GGG's docs said on 2026-12-03: "We are currently unable to process
   new applications." Re-check each league; nothing may depend on it.

GGG restricts tools that read the screen or the clipboard automatically. The paste box is
fine because you press Ctrl+C and paste into a web page yourself; the site never watches the
clipboard.

## 5. Direction 2: power screens

1. **Screener** (Market page, grown up): column chooser, saved views (URL and server),
   compound filters (`chg7d < -20% & vol24h > 50 & prior.next > +30% & agree ≥ 4/5`), group by
   subcategory with totals, watchlist pins, CSV export, treemap mode. New columns: prior to
   your horizon, artifact flag, band width (spread), days of stock cover, liquidity tier,
   hour-of-week cheapness, Ex-numeraire change, rank in category, distance from 30-day
   high/low.
2. **Item workstation**: stackable panes (candles, volume, stock, band width, RSI/z,
   hour-of-week heatmap, return distribution at this league age), past leagues overlaid by
   age with the median projected to your horizon, markers for events, your fills and past
   advice, a draggable target line that becomes an alert, compare up to four items.
3. **Workspaces**: drag-and-drop dashboards from widgets (Angular CDK), saved presets
   ("Morning check", "Launch week", "Loot").
4. **Lifecycle explorer**: per-day phases early on, category rotation (what gets hot when),
   league selection, artifact hatching.
5. **Backtest lab**: turn a screener filter into a rule and run it over past leagues against
   hold-Div. It feeds the track-record badges on the simple screens.
6. **Market-wide**: breadth, CPI, category indices, treemap, unusual moves, correlations.
7. **Ctrl+K command palette.**

## 6. Cross-cutting
- Expected value in Div per action, after spread, gold fee and liquidity cap; rank on it.
- Confidence as one 3-level badge (leagues, agreement, liquidity, artifact checks).
- `advice_eval`: every pick stored and scored after 1/7/28 days; track-record badges.
- Events entered by hand (past patches now, 1.0 notes when they land); markers everywhere.
- Data hygiene: subcategories, `Gem`/`Gems`, names.

## 7. Order

| When | What |
|---|---|
| Before 1.0 (now → 12-10) | Findings 1–3 with artifact flags (§1.3). Profile with play window and auto league day (§1.1–1.2). Holdings grid + CLI (§4.1). poe.ninja unique-item snapshots start now, so data exists by launch. |
| Launch week | Today page on the decision model, Telegram `/brief`, "Watch for these drops" + price-check box (§3.1), first generated loot filter (download). Events from the 1.0 notes. |
| Weeks 2–4 | Gear-up cash-out plan, `advice_eval` and badges, My stash, league clock, screener v2, item economy screener (§3.2). |
| Later | Backtest lab, lifecycle explorer v2, workspaces, palette, Ask. |

## 8. Decisions and open questions

Answered 2026-12-03:
- Zero wealth in current leagues; starts 1.0 from scratch. No transition planner.
- Plays the fresh 1.0 league: the challenge league if 1.0 launches with one next to Standard,
  otherwise the only league. VERIFY in the patch notes which it is.
- Has a hideout and a Merchant tab: "sell to players" = list in the Merchant tab.
- GGG OAuth registration is closed, so the Characters and item-filter APIs are out.

Still open:
- Milestones (default: gear-up at week 3, stop at week 8) and effort budget.
- OK to add poe.ninja unique-item snapshots and a community drop-level dataset.
- Loot filter base and strictness; does the game run on the same machine as the host?
- Telegram bot token; off-machine backup for `data/raw`; later a Claude API key and budget.
