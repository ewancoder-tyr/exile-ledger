# Analytics and dashboard

The dashboard is a first-class feature: a stock-market-style terminal for the PoE2 currency
economy. It is where the buy/sell rankings live, where every alert links to, and where the
user checks whether the advisor is worth following.

Stack: an **Angular** single-page app in `web/` (current Angular, standalone components,
signals, strict TypeScript), talking to the ASP.NET Core JSON API in `Ledger.App`. Charts
are drawn with TradingView **Lightweight Charts** (Apache-2.0; keep its attribution link),
wrapped in one reusable chart component; the heatmap/treemap uses a small dedicated
component (plain SVG or d3-hierarchy), not a second charting framework. The production
build is copied into the host image and served as static files by `Ledger.App`, so there
is still one container and no CORS; in development `ng serve` proxies `/api` to the host.
API DTOs are the contract: generate the TypeScript client from the OpenAPI document rather
than hand-writing types. All numbers come from precomputed tables; endpoints do not run
heavy queries. Grafana stays for operational metrics only (ingest lag, errors, job durations).

Global controls on every page: league, numeraire (Div / Ex / Chaos), time range, calendar
time vs league age, category filter, minimum-liquidity filter. Times shown in Asia/Tbilisi.
Every page states the age of the newest data ("as of 14:00, 1 h 20 min ago").

## 1. Rankings: "Best to buy" and "Best to sell"

Two separate ranked lists per league, recomputed every hour.

**Columns**: rank, item, category, price (Div and Ex), change 1h / 24h / 7d, 7-day
sparkline, 24h volume, listed-stock trend, score (0–100), confidence, one-line reason.
Clicking a row opens the item page. Sortable by any column; filter by category, liquidity
and "items I hold" (the sell list defaults to holdings first, since you can only sell what
you have).

**Score** — a weighted sum of named factors, every one shown in a breakdown on hover so the
ranking is never a black box:

| Factor | Buy list likes | Sell list likes |
|---|---|---|
| Lifecycle | price below where past leagues were at this league age, with a rising expected path | price above the past-league path, with a falling expected path |
| Value vs own history | price well below its rolling median (robust z-score) | well above it |
| Trend | 24h and 7d momentum turning up | momentum turning down |
| Supply | listed stock of the item shrinking | listed stock growing |
| Demand | traded volume rising | traded volume fading |
| Event | a recent event row predicting a rise | one predicting a fall |

Gates applied before scoring: minimum 24h volume, minimum hours-with-trades, known item or
enough history, and enough price confidence. Items failing a gate are not ranked; a
separate "thin markets" tab lists them without a score.

**Honesty rules**
- Version 1 uses fixed, documented weights and only the factors that need no model (value,
  trend, supply, demand). Lifecycle and event factors join when their inputs exist.
- The lists are evaluated like a strategy: for each past league, does the top decile of the
  buy list beat the bottom decile and beat holding Div over 1, 7 and 28 days? The result is
  shown on the page ("historical hit rate of this list: …"). Until that evaluation exists,
  the page carries a visible "unvalidated ranking" label.
- Scores rank opportunities; they are not forecasts. Sizes and timing come from alerts.
- A ranking row never bypasses the alert rules: alerts still require a strategy that passed
  evaluation.

Related lists on the same page: top gainers / losers (1h, 24h, 7d), volume leaders,
biggest stock build-ups and drawdowns, new items first seen in the last 7 days, unusual
moves (robust z-score above threshold).

## 2. Market overview page

- **Div:Ex headline chart**: live league against the past-league envelope by league age
  (median line, min–max band), with event markers.
- Chaos:Div, Chaos:Ex and the Mirror index (Div per Mirror, smoothed).
- **"PoE CPI"**: basket index of the top-N liquid items, base 100 at league day 3.
- **Heatmap / treemap**: tiles per item grouped by category, sized by 24h volume, coloured
  by 24h change (the classic stock-market map).
- **Market breadth**: advancers vs decliners per day, share of items above their 7-day
  average.
- Total traded volume and number of active markets per hour (economy activity and
  "economy maturity": cumulative volume share by league age).
- Category indices: one line per category (omens, essences, runes, gems, fragments, …).
- Ticker strip of the anchors and the day's biggest movers.

## 3. Item page

- **Price chart**: candlesticks at 1h / 4h / 1d, switchable to a line. Candles are built
  from hourly VWAPs (open = first hour, close = last, high/low = extreme hourly VWAPs).
  The raw executed band is an optional faint overlay, because its edges are outliers.
- Volume bars under the price; **listed stock** of both sides as a second pane.
- Overlays: moving averages (24h, 7d), Bollinger bands, RSI, rolling median used by the
  score.
- **Past-league overlay**: the same item in earlier leagues aligned by league age, plus the
  expected path once the lifecycle model exists.
- Event markers (patches, hotfixes, exploits) and markers for the user's own fills and
  past alerts on this item.
- Price in every quote it trades against, with the pricing path and confidence.
- Hour-of-week heatmap: when this item has historically been cheap or expensive.
- Score breakdown, current rank on both lists, and open alerts for the item.
- Compare mode: overlay up to four items, normalized to 100.

## 4. Cross-league and research pages

- League comparison: any item or index across leagues by league age.
- Hardcore vs softcore, and the current league vs Standard (convergence).
- Correlation matrix of the most liquid items; pairs that moved together or diverged.
- Hour-of-week heatmaps for the top pairs.
- Event study viewer: pick an event, see average abnormal moves around it.

## 5. Portfolio and performance pages

- Net worth over time in Div, Ex and Mirror index, against the benchmarks: hold Div, hold
  Ex, do nothing.
- Allocation by item and category; unrealized and realized P&L per item; gold spent.
- Order-slot and gold-budget usage.
- Alert history: what was recommended, what was done, outcome after 1/7/28 days, hit rate
  per strategy, real vs paper P&L, **actions per Div earned**.
- Strategy pages: backtest equity curve, drawdown, per-league results, current paper
  positions. Every alert links to its strategy page and its item page.

## 6. Data behind it

All derived, all rebuildable from `market_hour`:

- `price_hour` — hourly VWAP per item and numeraire with confidence.
- `candle(league, item, numeraire, interval[1h|4h|1d], ts, open, high, low, close, volume,
  stock_item, stock_quote)`.
- `item_stat(hour, league, item, chg_1h, chg_24h, chg_7d, vol_24h, stock_chg_24h, z_value,
  rsi, ma_24h, ma_7d, …)` — one row per item per hour; feeds lists, heatmap and breadth.
- `ranking(hour, league, list[buy|sell], item, rank, score, factors jsonb, confidence,
  reason)` — kept historically so the lists can be evaluated after the fact.
- `index_hour(hour, league, index[div_ex|chaos_div|mirror|cpi|category:*|breadth], value)`.
- `league_curve(item_or_index, league_age_h, median, lo, hi)` — past-league envelopes.

Indicator and scoring code lives in `Ledger.Core` as pure functions with tests; the hourly
job writes the tables after each new CX hour is ingested.

## 7. Plan ahead: item lifecycle by league age

Asked for by Ivan (2026-12-03): he plays slowly through the campaign and wants to know
ahead of time what tends to get expensive or cheap at which point of a league.

- Phases of league age: day 0–3, 3–7, 7–14, 14–30, 30–60, 60–120, 120+.
- Per past league (challenge/event, softcore and hardcore separately) and item: the
  volume-weighted median of hourly VWAPs inside each phase, in Div and Ex
  (`lifecycle_value`; phases with fewer than 6 traded hours are skipped).
- Across leagues: level per phase as an index (100 = the item's own median in that league)
  with min–max (`lifecycle_agg`), and the return of holding from any phase to any later
  phase: median, worst and best league, and the share of leagues agreeing with the median's
  sign (`lifecycle_move`). No fitted curves: five or six leagues.
- Dashboard page "Plan ahead": pick "I am at" and "hold until" phases → items that
  historically rose (buy/hold) and fell (sell now), with agreement counts; heatmap of
  levels by phase. Exalted in Div falling is the "convert spare Ex" signal.
- A still-running league contributes the phases it has reached. Unvalidated, priors only.

## 8. Long term: holding in the permanent league

Ivan intends to stay in the 1.0 permanent (Standard) league and keep accumulating; the
question is which assets keep their value. EA Standard (Dec 2024 →) is the closest analogue:
it began as the fresh economy and became the permanent league when Dawn of the Hunt started.

- Segments: `all` (from Standard's start) and `permanent` (from the first challenge league
  start; excludes the EA period when Standard was itself the fresh economy).
- Per item, from daily closes (`longterm_item`): CAGR in Div and Ex, annualized
  volatility, max drawdown in Div, median daily traded value.
- Holding returns over 30/90/180/365 days for every start day (`longterm_hold`): median,
  10th/90th percentile, share of windows that kept value, in Div, Ex and Chaos. Windows
  overlap: `n_eff = span / horizon` is the honest sample size and is small.
- Effect of challenge-league starts and ends on Standard prices, from 7 days before to 30
  days after (`longterm_event`): a league ending dumps its wealth into Standard.
- Dashboard page "Long term": stores of value vs value bleeders at a chosen horizon,
  event effects, Div:Ex and Chaos:Div in Standard with league markers.

## 9. Decide: one verdict for everything, one yardstick

Asked for by Ivan (2026-12-04): "when I find loot and currency, what do I buy, sell now, hold and sell later, hold
for good, or vendor?", across currency, uniques and non-unique items together, and "is a Mageblood inflating faster than
my Divines?".

- **One measure for every asset:** the expected change in **purchasing power** from today's league phase to the player's
  horizon. For any asset it is its past-league move in Divines (`lifecycle_move` for exchange items,
  `unique_lifecycle_move` from poe2scout for uniques) combined with the Divine's own change against the volume-weighted
  basket of everything traded (`StoreOfValue`). The Divine gets a row too, so "Divine vs Mageblood" is a direct comparison.
- **One verdict per asset** (`Ledger.Core.Analytics.Decide`, pure, tested): Buy, Sell now, Hold and sell around a phase,
  Store of value, Sell when convenient, Check by hand, Vendor. Rules and thresholds are in the class comment: a prior
  needs 3 leagues and 60% agreement; a buy needs even the worst league to beat Divines after costs and a liquid market;
  below the sell bar (profile `LootMinEx`) an item is vendored unless history has a clear call; currency is judged as a
  stack, so cheap falling currency is "convert in bulk", not "vendor".
- **Adjustable thresholds** (`DecideRules`): the sell bar (Ex), rise to hold for, fall to sell ahead of, league agreement
  and past leagues needed are sliders on the page, each down to zero (leagues: one), with "Reset to defaults". Overrides
  live in the browser (`localStorage`) and go to `/api/decide` as query parameters; omitted ones keep the defaults.
- **Non-unique items** have no price feed (poe.ninja's `BaseType` overview is PoE1 only; the trade API is off limits), so
  they come from a hand-kept reference (`NonUnique`, `NonUniqueData`): bases crafters want by item level, plus rules of
  thumb for rares. The price-check box uses it for normal, magic and rare items.
- **Pasted drops are read by their modifiers** (`DropCheck`, 2026-12-05): Find and the Loot price check parse the item's
  modifier lines and properties (`ItemText`: mods, gem level, waystone tier, quality, sockets, unidentified) and answer
  "player trade or NPC". Gear scores coarse strong/good signals (+skill levels, movement speed on boots, life, total
  resistances, Spirit, physical/spell damage, speed, crit, rarity, energy shield; over-quality/sockets): ≥ 4 points or two
  strong → sell to players (price on the trade site), ≥ 2 → price-check, else NPC (or disenchant/salvage). Boots below 20%
  movement speed are vendored. Waystones: T15+ rare (or high quantity) sell, lower tiers are "use it" (run them).
  Tablets, jewels (3+ wanted modifiers) and unidentified rares have their own rules. A base name typed into Find
  (`game_base`) gets the same reading without modifiers. Since 2026-12-08 each explicit modifier is read against its
  base's tier ladder (`ModTiers`, game data): strong = one of the two best tiers, good = the top third; the fixed
  numbers are only the fallback when the base is unknown. The answer lists every good tier ("T1/10 +190 to maximum Life").
- **Ported from the overlay tools** (2026-12-08, `docs/thirdparty-tools.md` §2): full-stack value and "trades ≈ N an
  hour, mostly against X" in the price check and Find; related items on Find (fragment → boss drops, keys → uniques,
  items used together); unidentified uniques list every unique on their base; per-tier price bounds for the generated
  filter with a preview (`/api/lootfilter/preview`); stash-search text for a Decide list (`/api/stashsearch`).
- **Looted currency on the Loot page** is grouped by its Decide verdict: convert now (usually falls), hold and convert
  around a phase (usually rises), sell whenever (no edge); cheap items with no call are in the collapsed list. The row
  note is the Decide reason, so Loot, Find and Decide say the same thing.
- **When to sell a wanted base** (`BaseLifecycle`, research report 4): PoE1's plain ilvl 82–86 bases from poe.ninja's
  PoE1 data dumps, per class, as two estimates of the move in Divines: PoE1 directly, and the PoE1 move in Chaos carried
  over to PoE2's Exalted (bases are priced in the everyday currency) times PoE2's measured Exalted-in-Divines move. A
  direction counts only where both agree. Early league both say bases lose value in Divines (sell soon); later they
  disagree (no clear edge: sell when you find it). Never a buy: there is no price to buy on.
- **Compare chart:** any assets (default Divine, Exalted, Chaos) as a purchasing-power index by league age, 100 at the
  first phase with a price (`/api/compare`).
- Page `/decide`; API `/api/decide`, `/api/compare`. Before launch, current prices are past leagues' prices at the same
  league day; uniques without a price yet (endgame chase items) are listed as "check" with their history.
- Unvalidated: the verdicts reuse the backtested lifecycle priors (`research.md`, cross-league backtest) but the combined
  rule itself has no hit rate yet.

## 10. One yardstick, one context (2026-12-04)

Every page used to compute its own numbers: Today ranked Advice's shrunk score, Decide its raw median and a purchasing-power
product, Where to hold its own per-league comparison, Plan ahead the raw lifecycle medians. The same item showed three
different "expected" values and the pages disagreed. Now:

- **Expected** (`Ledger.Core/Analytics/Outlook.cs`) is the one headline per item and span: the past-league median move in
  Divines, log-clamped at ±1.5, shrunk by `max(0, 2·agree − 1) · N/(N+2)` (the shrinkage Advice was backtested with), then net of
  the 4.5 % round trip. Decide, Today, Where to hold, the screener (`PriorDto`), Plan ahead (`PhaseMoveDto`), Loot and Uniques all
  carry it from the same `lifecycle_move` prior, so the same item has the same Expected everywhere. Raw median, worst..best,
  after-costs, worst-after-costs and purchasing power stay as detail columns. `Confidence` (high/medium/low) labels N and agreement.
- **One purpose, one ranking key**: Buy / hold and the screener rank by Expected; Sell now by the biggest expected loss; where to
  keep wealth (Store of value, Where to hold, Today's hold card) by the worst league after costs (safety first). Each list says so.
- **Today is Decide sized to the stash**: its buys are Decide's Buy rows, its sells Decide's Sell now rows, its Ex/Chaos lines the
  anchor rows, all ranked by Expected (`PlayerApi.TodayAsync` → `DecideCoreAsync`). The live 7-day-trend and stretch nudges of the
  old Advice ranking are gone from Today; the live adjustment is now "what is left of the usual move" (`MovedSoFar`), applied to
  Decide's priors and Where to hold alike. `/advice`, the advice log and the backtest still use `Advice.Rank`, whose score now
  calls `Outlook.ShrunkLog`, so what the track record measures is the shown Expected before costs.
- **Where to hold** keeps its stricter per-league comparison (items must trade in 75 % of the hours of both phases) for its In
  Div/Ex/Chaos, basket and worst-league columns and for picking "best"; its Expected column is the shared one.
- **The view context** (`ViewQuery.cs`, resolved once in `PlayerApi.ContextAsync`): `league` (id; omitted = the profile's league,
  before 1.0 the planned league priced from the current one), `from`/`to` (phase indices; omitted = now → the horizon's phase) and
  the rules `minSellEx, minLeagues, minAgree, holdMove, fallMove, minVol`. Every API GET carries them (the SPA's `ViewService`
  sets `ApiService.extraQuery`), so every page shows the same league, span and rules. `/api/context` (public) returns the resolved
  context: league, data league, span labels, phases, the rules in force and their defaults.
- **Rules** are one set: `PlayerProfile.Rules` (`DecideRules`, now with `MinVolDiv`, the liquidity line) plus `LootMinEx` as the
  sell bar. Signed in, the context bar saves them to the profile (Telegram uses them too); signed out they stay in the browser and
  travel as query parameters. The liquidity line replaces the separate 20 Div/day store floor, the screener's and Plan ahead's
  "min volume" inputs and Long term's "min liquidity".
- **Full data / Focus** (`shared/columns.ts`): Full shows every column and row. Focus shows the columns picked per table
  (`ColDef.noise` columns start hidden) and hides rows below the rules (too few leagues, too thin, no trade to make); a line over
  each table counts what was hidden and offers "show everything".
- **Guides**: the page guide has its own teal style, a large "✕ Hide guide" and a site-wide "? Guides on/off" in the context bar.

### Counting in Exalts (2026-12-17)

The context bar's **Count in: Div / Ex** switch changes the yardstick of the whole site, for a campaign player who owns no
Divine yet. It is not a relabelling: prices, past-league moves, agreement, costs and verdicts are measured against holding
Exalted Orbs.

- **Transport.** Kept in the browser (`exile-ledger.unit`), sent as `X-Unit: ex` (or `?unit=ex` on plain links such as the
  loot filter), switching reloads the page. `Ledger.Core.Unit` is ambient per request, like `Loc`. Nothing sent = Divines. Telegram
  takes it from the account; workers and the advice log stay in Divines.
- **API contract.** "...Div" fields carry the chosen unit, their "...Ex" partners the other one; `exPerDiv` is always the real
  rate. `context.unitPerDiv` turns the Div-based liquidity rule into the unit.
- **Moves** come from `median_ex/lo_ex/hi_ex/agree_ex` (migration 0019). Live values are the Div values times the current rate.
  "Moved so far" stays in Divines in both views, because the anchors, left unadjusted, already carry the currency's own drift.
- **Verdicts.** Exalts usually lose buying power, so the Ex view says "hold" and "buy" more often and flags Exalted itself as
  "sell now" when it loses more than the fall rule. Today starts buys at 100 Ex and lists actions gaining 1 Ex or more
  (hand-set for small purses, not converted from the Div lines).
- **Computed twice, stored by `unit`** (migration 0020): the backtest and the long-term tables hold a `div` and an `ex` set. In
  `ex` rows the `..._div` columns are in Exalted. The Ex run swaps the two price columns and gives Exalted the Divine's role, so
  the rules are the same code. z and RSI of the latest hour are in `item_latest.signals_ex`. After the upgrade the first
  worker run fills all of these by itself.
- **How good the Ex verdicts are** (loo, 2026-12-17, all spans): direction 76% (Div: 67%), buys paid off 95% (88%), "hold X instead"
  55 of 56 (43 of 53), but **sells only 62% (81%)**. For day 3–7 → 7–14: direction 63%, sells 60%. Exalted itself falls, so
  most things rise against it: a "sell into Ex" verdict is weak evidence, a "do not sit on Ex" one is strong.
- **Account unit.** `app_user.unit` (`PUT /api/me/unit`, `/unit ex|div` in Telegram) decides what Telegram and launch notices
  count in. A browser that never picked follows the account; a pick is sent to the account once.
- **Still in Div by design:** the advice log (one comparable series), the stored liquidity rule (shown and typed in the unit at
  today's rate), and the loot filter's beam and sound levels (shown as approximate Ex).
- **Long term** uses the permanent league with the longest measured history: 1.0 opened a second one ("Early Access") with none,
  which had left the page empty.
- **Texts** use placeholders filled by `dict`: `{U}` Div/Ex, `{O}` the other, `{Us}` Divines/Exalts, `{U1}` Divine/Exalted,
  `{O1}` the other. In C#: `Unit.Short`, `Unit.Plural`, `Unit.One`.

### Counting in Chaos (2026-12-18)

The unit switch has a third position, **Chaos**, built the same way as Ex: a yardstick, not a relabelling.

- **Roles.** Each unit gives the anchors roles (yardstick, other, third): Div (Div, Ex, Chaos), Ex (Ex, Div, Chaos), Chaos
  (Chaos, Ex, Div). `Unit.Roles` / `Unit.Rotate` and `PhaseValue.InUnit()` rotate stored values into those roles, so every
  rule written for Divines runs unchanged. API: "…Div" = yardstick, "…Ex" = other, "…Chaos" (Where to hold, long term) = third.
  `context.chaosPerDiv` joins `exPerDiv`; core code takes a `Rates` (Ex and Chaos per Divine) wherever it converts.
- **Stored** (migrations 0021–0022): `lifecycle_value.price_chaos`, `lifecycle_agg.median_chaos`, `lifecycle_move` and
  `unique_lifecycle_move` `median/lo/hi/agree_chaos`, `scout_unique_day.avg_chaos`, `item_latest.signals_chaos`, index
  `volume_chaos`, and a `chaos` set in the backtest and long-term tables. The derive worker rebuilds the lifecycle when Chaos
  prices are missing, and the backtest reruns when its `chaos` rows are.
- **Live rows** in Chaos: Div changes divided by the Chaos Orb's own Div change; the Divine moves by the inverse of the Chaos
  Orb's; the Chaos Orb itself (constant in Chaos) is shown in Exalted. RSI/z come from `signals_chaos`.
- **Verdicts.** Like Exalted, Chaos is "the currency you count in", not a store. Early in a league Chaos usually gains buying
  power (+38% from day 3–7 to 7–14 in past leagues, 2026-12-18), so the Chaos view says "convert into Chaos" more often; it
  also swings 20–40% a day, so its verdicts change more often. Today's bars: buys from 10 Chaos, actions gaining 0.1 Chaos.
- **Every price in all three.** Hovering a price (`[appPrice]`, `shared/price-tip.directive.ts`) shows it in Div, Ex and
  Chaos at today's rates.

### Currency Exchange page (2026-12-18)

`/exchange` (`GET /api/leagues/{id}/exchange`): every item traded in the last 3 days priced in Div, Ex and Chaos at once
(`…InDiv/InEx/InChaos`: real currencies, not the unit's roles), each with its 24h and 7d change in that same currency, the
in-game ratio when paying in Exalted ("4.3 per Ex" / "1.7 Ex each"), traded value (unit) and the pair it trades against most
(24h share of units). The anchors are priced from the header rates (`div_ex`, `chaos_div`, `chaos_ex`), and cross changes use
those rates' changes, so the table agrees with the header. Defaults: category Currency, popular only (traded ≥ the liquidity
rule), cheapest first.

## 11. Navigation and help

Fourteen pages answer different questions, so none was merged; they are grouped instead. Pages that answer the same
question with different data stay apart (Market = exchange items from CX; Uniques = poe.ninja/poe2scout listings), and
pages that look alike differ in the question: Plan ahead = any phase→phase span, item by item; Where to hold = which
asset to park wealth in over *your* horizon, after costs; Long term = the permanent league after the challenge league.

- **Nav** (`app.ts`, `NAV`): Today · Decide · Loot · Stash, then menus **Economy** (Overview, Market, Uniques) and
  **Research** (Plan ahead, Where to hold, Track record, Long term), Help, and a ⚙ menu (Settings, theme, text size, Data
  health). Under it the context bar (§10). A grouped page shows its siblings as tabs; an item page belongs to Economy.
- **Cross-links:** Decide verdicts appear on the item page, in the Uniques detail and as a column on Stash; Decide reads
  `?q=`, `?kind=`, `?held=1`, `?verdict=`; Uniques reads `?u=<key>` (opens the detail) and `?q=`; Today cards, Stash rows
  and Loot price checks link to the item or unique.
- **Help** (`web/src/app/help/`): content is data (`help/pages/<group>.ts`, one `PageHelp` per page: question, what, why,
  cadence, how-to, tour steps, scenarios, related pages). `<app-page-help key>` under each title is a slim bar that opens
  into the how-to and scenarios (open on first visit, then remembered per page). Guides are off by default (2026-12-05):
  each page shows a small "? Guide" pill, and the context bar's Guides button turns them all on. **▶ Take the tour** (or `?` anywhere)
  dims the page and moves an animated spotlight over `data-help="<page>.<part>"` elements; each scenario's "Show me"
  runs a short tour with its own text. `appTerm="<key>"` marks a glossary term: dotted underline, tooltip with what it is
  and how to use it (an existing `title` becomes the tooltip's "Here:" note). Glossary: `help/glossary.ts` plus each
  group's `*_TERMS`. `/help` is the full guide: start here, routine, question → page, signal → decision, every page by
  importance, a feature showcase and the searchable glossary.
- `help/help.spec.ts` fails if a tour target has no `data-help` in any template or an `appTerm` key does not resolve.

## 12. Build order

1. Overview with Div:Ex vs envelope, movers and volume leaders; item page with candles,
   volume and stock. Purely descriptive, needs only `price_hour` and `candle`.
2. Buy and sell lists v1 (model-free factors, "unvalidated" label), heatmap, breadth, CPI.
3. Portfolio and alert-history pages once holdings and fills are being recorded.
4. Ranking evaluation, lifecycle and event factors, strategy pages, research pages.
