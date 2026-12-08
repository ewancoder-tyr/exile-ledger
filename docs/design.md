# Design

## Goals

- Durable, replayable dataset of all PoE2 CX history (raw responses kept, tables derived).
- Cross-league analytics aligned by league age so leagues compare like-for-like.
- A stock-market-style dashboard with buy/sell rankings and rich charts (`analytics.md`).
- A signal engine whose every strategy is backtested and paper-traded before it may alert.
- Few, specific, actionable alerts with invalidation conditions, delivered to the phone.
- Honest performance tracking: does following the advisor beat "just hold Divines"?

Non-goals: any automated in-game action, RMT of any kind, undocumented GGG endpoints,
account sharing or multiple game clients.

## Architecture

```
 GGG CX history ──▶ CX worker (backfill, then hourly tail) ──▶ raw .zst files ─┐
 poe.ninja ───────▶ snapshot worker (names, cross-check) ─────────────────────┤
 patch notes, ────▶ text worker ─▶ events (hand-entered first, LLM later) ────┤
 forums, Reddit                                                               ▼
                         PostgreSQL: league, item, market_hour, ninja_snapshot, text_doc,
                         event, price_hour, candle, item_stat, ranking, index_hour,
                         signal, alert, holding, fill
                                                                              │
          Ledger.Core (pure): pricing ─▶ indicators ─▶ rankings ─▶ strategies ─▶ signals
                                                                              │
              ┌───────────────────────────────┬───────────────────────────────┤
              ▼                               ▼                               ▼
   Angular dashboard (charts,      alert pipeline (rank, dedupe,       CLI `ledger`
   buy/sell lists, portfolio)      batch, explain) ─▶ Telegram
```

One host process runs the workers, the JSON API, the Telegram bot, and serves the built
Angular dashboard as static files.
The CLI shares the same libraries. Metrics and traces go out via OpenTelemetry to Ivan's
existing Prometheus/Grafana stack (ingest lag, hours missing, request errors, job times).
Docker Compose on the VPS first; Helm/k8s manifests for the homelab later, optional.

## Data model (first cut)

Source tables
- `league(id, name, realm, hardcore, private, kind[challenge|event|standard|ea],
  first_hour, last_hour, start_utc, start_source[derived|manual], notes)`
- `item(id, path UNIQUE, name, category, first_seen_hour, mapped, tags jsonb)`
- `raw_hour(realm, hour PK, status[ok|missing|error], fetched_at, sha256, bytes, file_path)`
  — immutable.
- `market_hour(hour, league_id, item_id, quote_id, vol_item, vol_quote, stock_item_lo,
  stock_item_hi, stock_quote_lo, stock_quote_hi, lo_item, lo_quote, hi_item, hi_quote)`
  — PK `(league_id, item_id, quote_id, hour)`, integers exactly as received, canonical
  orientation (pick one rule and document it). About 25M rows for the full history: plain
  Postgres, BRIN index on `hour`.
- `ninja_snapshot(ts, league, type, item, primary_value, volume, max_volume_currency,
  max_volume_rate, raw jsonb)`
- `text_doc(id, url, source, fetched_at, published_at, hash, title, text, extracted jsonb)`
- `event(id, ts, league_id, kind[patch|hotfix|exploit|announcement|meta|other], title, url,
  summary, affected_items, expected_direction jsonb, confidence, source_reliability)`
- `gold_fee(item_id, per_unit_gold, measured_at)` — editable.

Derived tables (all rebuildable from `market_hour`; see `analytics.md`)
- `price_hour`, `candle`, `item_stat`, `ranking`, `index_hour`, `league_curve`.

Advisor tables
- `signal(id, ts, strategy, league_id, item_id, quote_id, side, target_ratio, size, expiry,
  score, features jsonb, rationale)`
- `alert(id, ts, signal_ids, channel, priority, body,
  status[sent|acked|done|skipped|partial|expired])`
- `holding(item_id, qty, updated_at)` (implemented: the current snapshot for the profile's
  league), `profile(doc jsonb)` (implemented), `account_state(ts, gold, open_orders, note)` —
  manual snapshots.
- `fill(id, ts, league_id, gave_item, gave_qty, got_item, got_qty, gold_spent, alert_id,
  paper bool)` — real trades entered by hand, and paper trades from the engine.

## Core computations

- **Price**: hourly VWAP = `vol_quote / vol_item` on the direct pair. Price an item in Div
  via the direct Div pair when liquid, otherwise through the most liquid path via Ex or
  Chaos (max liquidity, not shortest). Carry confidence (volume, path length, band width).
- **Smoothing**: volume-weighted rolling median over several hours for anything shown as
  "the price"; single hours are noisy.
- **Numeraires**: Div (primary), Ex (small trades), Chaos, and a **Mirror index** (Div per
  Mirror, heavily smoothed) for "real" wealth.
- **PoE CPI**: basket index of the top-N liquid items; plus per-category indices.
- **League age**: `hour − league.first_hour`. Nearly every comparison uses it. Also an
  "economy maturity" feature: cumulative volume share by league age.
- **Envelopes**: median and min–max of past softcore leagues by league age, for Div:Ex and
  per item; the live league is plotted against them.
- **Indicators**: returns over 1h/24h/7d, moving averages, Bollinger bands, RSI, robust
  z-score against rolling median, stock and volume trends.
- **Anomaly and regime detection**: robust z-scores on log returns; CUSUM on Div:Ex and key
  items first, BOCPD if CUSUM misses real events; match breaks to `event` rows by time.
- **Gold fee**: treated as a hard daily budget by default; optionally converted to Div
  using a configured gold-income assumption.
- **Arbitrage graph** (experiment only): Bellman-Ford on −log rates for a cycle census.
  Hourly VWAPs are not simultaneous quotes, so results are indicative at best.

## Strategies

Each is a pure `IStrategy` in `Ledger.Core`.

| # | Strategy | Status |
|---|---|---|
| 1 | **Inflation hedge / convert**: Ex holdings above a threshold while the envelope says Ex keeps deflating → recommend Ex→Div; later Div→top-tier sink items only if H3 is confirmed and capital is large | Ship for launch week, default on |
| 2 | **Sell into early demand**: user holds an item whose past-league path decays after week N → "sell now at ≥ X" | Ship for launch week |
| 3 | **Spread capture / market making**: paired limit orders on liquid pairs | Experiment; needs live book readings from the user |
| 4 | **Triangular arbitrage**: only cycles persisting ≥ 2 consecutive hours | Experiment; not validatable from hourly data |
| 5 | **Hour-of-week timing**: place orders in historically cheaper windows | Paper-trade if H6 holds |
| 6 | **Event-driven swing**: patch note or exploit changes supply/demand for X → small position before repricing; LLM extracts, quant layer checks against event-study effect sizes | After event study |
| 7 | **Lifecycle model**: per-item expected path by league age, updated with live data → expected Div value in 7/14/28 days → buy/sell/hold | After backtester |

The buy/sell rankings (`analytics.md`) are a view over the same factors; they inform the
user but do not themselves raise alerts.

## Backtesting rules

- Event-driven over hourly bars. Hour `H` is usable from `H + 1h + ingest delay`, plus the
  user's reaction delay (default 2 h, configurable).
- **Fill model** (conservative, because band edges are outliers): a limit order at price
  `r` fills in an hour only if that hour's VWAP is at `r` or better for us, capped at 10%
  of the hour's volume. A market order fills at VWAP worsened by a slippage factor
  calibrated from band width. Gold is charged at placement and never refunded.
- Constraints: at most 10 open orders minus a personal reserve (default 3), capital from
  recorded holdings, a cap per non-Div item.
- Benchmarks: hold Div, hold Ex, the naive "inflation ladder", do nothing.
- Report P&L in Div and Mirror index, a Sharpe-like ratio on daily returns, max drawdown,
  turnover, gold spent, and **human actions per Div earned** (the user's time is the real
  cost).
- Walk-forward where possible (tune on older leagues, test on newer) and
  leave-one-league-out as the cross-check. A strategy alerts for real only if it beats
  "hold Div" after costs out of sample, within the configured actions/day, and then holds
  up in at least two weeks of live paper trading. With six leagues this is a sanity check,
  not proof; say so in every report.

## Alerts

```
[BUY|SELL|CONVERT|CANCEL|INFO]  <item>  vs  <quote>
Place: limit @ <ratio>  (give <qty X> → get <qty Y>)   fee ≈ <gold>
Check in game first: best ask ≤ <r>  (data is ~1–2 h old)
Valid until: <time, Asia/Tbilisi>   Invalid if: <condition>
Why: <2–3 lines: strategy, evidence, expected edge after fees, confidence>
Size: <qty> (<% of holdings>)   Slots after: <n>/10
<link to the item page and the strategy's backtest page>
```

- P1: time-critical (exploit, hotfix, a good order about to expire). P2: today. P3: briefing.
- P2 and P3 are batched into a **session briefing** the user pulls with a bot command when
  they sit down to play. Only P1 pushes.
- Quiet hours 01:00–09:00 Asia/Tbilisi except P1. Dedupe and per-item cool-down. At most 5
  alerts/day (config).
- The user answers done / skip / partial, which writes `fill` rows and feeds P&L.
- Holdings older than 3 days are treated as unknown; alerts become generic and say so.

## Player modes

- `campaign` (no CX access or tiny capital): strategies 1–2 plus INFO alerts about what is
  worth keeping. Never recommend store-of-value "ladder" purchases below about 20 Div of
  capital.
- `early_endgame`: adds 5 (and 3 as paper trades) on the most liquid pairs, small sizes.
- `endgame` / `trader`: everything that has passed evaluation.

Thresholds are configurable. The advisor may suggest a mode change; the user sets it.

## Portfolio input

Telegram commands and the CLI write the same tables:
`/hold divine 12 exalted 340 "omen of light" 1`, `/gold 1.2m`, `/orders 4`,
`/fill gave exalted 300 got divine 1 gold 36000`, `/brief`.
CLI equivalents: `ledger hold set …`, `ledger gold …`, `ledger orders open …`,
`ledger fill --gave … --got … --gold …`.

## LLM usage (Claude API)

- Turn patch and hotfix notes into `event` rows (affected items, direction, magnitude,
  confidence).
- Classify Reddit/forum posts for exploit and meta signals.
- Write the "Why" text of alerts and ranking reasons from structured features.
- Answer ad-hoc questions over the database through a read-only query tool.
- A "1.0 economic impact" note when the patch notes drop.

Rules: schema-validated JSON output; the LLM never emits a trade by itself; prompt, model
and output stored for audit; daily cost cap; no secrets or account data in prompts. A
stronger model for extraction, a cheap one for bulk classification; look up current model
IDs when implementing. For launch week, events are entered by hand.

## Roadmap

**Phase 0 — 2026-12-03 → 12-10**
- [x] Solution scaffold, compose with Postgres, build + test (CI once the repo has a remote).
- [x] CX client with contract tests on `tests/fixtures/cx`; backfill CLI (started 2026-12-03).
- [x] Normalize to `market_hour`; league discovery (incl. private flag); item table with
      names from poe.ninja; unmapped-path report (`ledger unmapped`).
- [x] poe.ninja snapshot (hourly in the host, `ninja_snapshot`) for overlap and validation.
- [x] `price_hour`, `candle`, `item_stat`, `index_hour`, `league_curve` (derive job).
- [x] Lifecycle by league age (`lifecycle_*`) and long-term holding in Standard
      (`longterm_*`) — asked for by Ivan on 2026-12-03, see `analytics.md` §7–8.
- [ ] Research reports 1–3 (`research.md`) — after the backfill completes.
- [x] Dashboard step 1: overview (Div:Ex vs envelope, movers) and item page.
- [ ] Back up `data/raw` off the machine.
- [x] 1.0 patch notes: `domain.md` updated, 331 item caveats entered (migration 0017), impact summary in `domain.md` (2026-12-08).

**Phase 1 — launch week**
- [x] Hourly tail with automatic discovery of new leagues; ninja polling (host workers,
      `Ledger__RunWorkers=true`). Realm change at 1.0 still needs `Cx__Realm` set by hand.
- [ ] Dashboard step 2: buy and sell lists v1, heatmap, breadth, CPI.
- [ ] Telegram bot: holdings input, `/brief`, strategies 1–2 in campaign mode.
- [x] Player profile (play window, milestones, objective), holdings (manual: no PoE2 stash API),
      Today page on `Ledger.Core.Analytics.Today`, loot advice (uniques via poe.ninja, currency
      via CX), price check from Ctrl+C text, generated loot-filter value layer, Uniques page,
      screener with priors to the horizon. See `proposals.md`.
- [x] Loot advice v2 (2026-12-03): exchange items filtered to what can drop at the character's
      level (`DropSources`); past leagues' prices at the same league day until the new league is
      6 hours old; filter tiers by character level (beams from 0.1 Div in the campaign); corrupted uniques left out of filter tiers.
- [x] Where-to-hold in Today and Telegram `/brief` (a capped "move X Div into Y" action), counting
      only what is left of the usual move from the current price in a live league.

**Phase 2 — weeks 2–4**
- [ ] Backtester, fill model, benchmarks; research reports 4–9.
- [ ] Ranking evaluation; portfolio and alert-history pages.
- [ ] Strategies 5 and 7 in paper trading; promote after passing the rules above.

**Phase 3 — ongoing**
- [ ] Text ingestion + LLM extraction; strategy 6; lifecycle and event factors in rankings.
- [ ] Experiments 3 and 4 as paper trades.
- [ ] Monthly self-review: alert hit rate, real vs paper P&L, actions per Div.
- [ ] Optional: homelab k8s deployment.

## Defaults chosen (change by telling Claude)

| Question | Default |
|---|---|
| Notifier | Telegram bot (ntfy possible as a push-only extra) |
| Dashboard | Angular SPA + Lightweight Charts, served by the .NET host; Grafana for ops metrics |
| Hosting | Docker Compose on the VPS; backfill may run locally first |
| Leagues for alerts | Softcore trade league; all leagues ingested and charted |
| Limits | 5 alerts/day, 3 order slots reserved, max 20% of wealth in one non-Div item |
| Trade-site API | Not used |

Still needed from Ivan: the contact email for the User-Agent, a Telegram bot token, and
(later) a Claude API key with a monthly budget.
