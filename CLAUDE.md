# CLAUDE.md — exile-ledger (PoE2 market advisor)

Self-hosted system that backfills the official Path of Exile 2 Currency Exchange (CX)
history, learns how currencies behave over a league's life, monitors the live league, and
shows it all in a stock-market-style dashboard (buy/sell rankings, charts), and sends the
owner **manually executable** trade recommendations. It never touches the game.

Owner: Ivan — senior .NET dev, Linux/Docker/k8s, self-hosts. Timezone Asia/Tbilisi (UTC+4).
Plays slowly (long campaign, endgame weeks after launch), so low-effort advice matters most.

**Key date: PoE2 1.0 "Conquerors of Wraeclast" launches 2026-12-11 (PST).**

## Read before working

| File | Read when |
|---|---|
| `docs/data-sources.md` | touching any ingest code; contains the **verified** CX API behaviour |
| `docs/domain.md` | you need game/economy context (currencies, CX mechanics, leagues) |
| `docs/design.md` | architecture, data model, strategies, alert format, backtest rules, roadmap |
| `docs/analytics.md` | dashboard, buy/sell rankings, charts, indicators and their tables |
| `docs/research.md` | hypotheses, unverified numbers from discovery, research deliverables |
| `docs/i18n.md` | adding or changing **any** user-visible text: every string ships in English and Russian |
| `docs/thirdparty-tools.md` | Exiled Exchange 2 / Scalpel: cross-check against poe.ninja, what was ported (Scalpel is AGPL: ideas only, no code or data) |
| `docs/using-overlays.md` | how to use the overlay features that stay in those tools, next to this app |

Anything marked **VERIFY** in those files is a belief, not a fact. Confirm it against the
backfilled data before building on it, then update the doc.

## Hard rules (GGG Terms of Use — not negotiable)

1. **Advise only.** No automated in-game action of any kind: no order placement, input
   automation, screen reading, log tailing, memory reading or packet sniffing. The human
   places every order.
2. **Documented/public endpoints only.** The trade-site API (`/api/trade2/...`) is
   undocumented; using it is reverse engineering under ToU 7i. Do not add it, even behind a
   flag, without Ivan asking for it explicitly.
3. **No RMT**, no account sharing, no multiple game clients. Never link to, integrate
   with, or take prices from real-money trading shops.
4. **Polite client.** Descriptive `User-Agent` (`exile-ledger/<version> (contact: <email>)`,
   email from config, never committed), honour `Retry-After`, back off on 429/5xx, cache
   everything, never re-fetch an hour already stored.
5. The dashboard footer carries: "This product isn't affiliated with or endorsed by Grinding
   Gear Games in any way."
6. **The LLM never originates a trade.** It extracts structure from text and writes
   explanations; a quantitative rule must confirm every recommendation.

## Priorities (in this order)

1. **Backfill the CX history now.** GGG warns old history may be removed, and the realm or
   league naming may change at 1.0. Raw responses are kept forever, byte for byte.
2. Verify the CX semantics from the data (`docs/data-sources.md` has the first pass).
3. Div:Ex-by-league-age curves for all past leagues: the prior for 1.0.
4. Descriptive dashboard: overview and item charts (they need only prices and candles).
5. Live tail, buy/sell rankings v1, Telegram alerts for the two low-effort strategies
   (convert, sell-early).
6. Everything else (backtester, more strategies, LLM text pipeline) comes after launch week.

Do not build later phases early. With eight days to launch, a working backfill and one
honest chart beat a complete architecture.

## Stack and layout

- .NET 10, C#. One deployable host (modular monolith); split only when a real reason appears.
- PostgreSQL (plain, no TimescaleDB: the whole history is ~25M rows). Npgsql + Dapper,
  binary `COPY` for bulk loads, SQL migrations via DbUp, checked in.
- Raw CX responses: zstd files on disk under `data/raw/cx/<realm>/<yyyy>/<mm>/<hour>.json.zst`,
  indexed by a `raw_hour` table (hash, size, fetched_at). Not in the database.
- Python only under `research/` (notebooks, charts). Never on a production path.
- Dashboard: Angular SPA in `web/` (standalone components, signals, strict TypeScript),
  charts with TradingView Lightweight Charts. It talks only to the JSON API; the TypeScript
  client is generated from the API's OpenAPI document. The production build is served as
  static files by the host, so there is one container. Endpoints read precomputed tables only.
- Docker Compose (Postgres + app): `deploy/compose.yml` locally (no sign-in, `Ledger__AuthDisabled`), the root
  `compose.yml` in production at https://exile.typingrealm.org (tyrmain; see `docs/deploy.md`: a `v*` tag deploys).
- Users sign in with Google (shared OverLab client id); profile, holdings, Telegram chat and push are per user,
  market data is shared and public. OpenTelemetry metrics to Ivan's existing
  Prometheus/Grafana, for operations only.
- Notifier: Telegram bot (supports commands, so it doubles as portfolio input).

```
src/
  Ledger.Core/      # domain types, pricing, indicators, rankings, strategies, backtester. Pure, no I/O
  Ledger.Data/      # Postgres access, migrations, raw-file store
  Ledger.Ingest/    # typed HTTP clients + workers: official CX, poe.ninja, text sources
  Ledger.App/       # host: workers, JSON API, static dashboard files, Telegram bot, alert pipeline
  Ledger.Cli/       # `ledger` — backfill control, portfolio entry, fills, ad-hoc queries
web/                # Angular dashboard
tests/              # unit + contract tests; tests/fixtures/cx holds real CX responses
research/           # notebooks and reports/*.md with PNG charts
docs/
deploy/             # compose
data/               # raw blobs (gitignored, backed up separately)
```

## Commands

```
dotnet build -warnaserror
dotnet test
docker compose -f deploy/compose.yml up -d db        # Postgres on 127.0.0.1:5433 (dev)
docker compose -f deploy/compose.yml up -d           # db + app (workers on) on 127.0.0.1:8080
dotnet run --project src/Ledger.Cli -- backfill      # resumable; holds a per-realm advisory lock
dotnet run --project src/Ledger.Cli -- status | derive [--full] | names | unmapped | normalize [--reset] | retry-failed
dotnet run --project src/Ledger.App                  # API + dashboard; workers only with Ledger__RunWorkers=true
dotnet run --project src/Ledger.App -- openapi $PWD/web/openapi.json   # export OpenAPI (absolute path: cwd is the project dir)
npm --prefix web run gen:api                         # regenerate web/src/app/api/schema.d.ts
npm --prefix web start                               # ng serve, proxies /api to 127.0.0.1:8080
npm --prefix web run build && npm --prefix web test
data/restart-app.sh                                  # dev: rebuild + restart the host on :8080 (no workers)
dotnet run --project src/Ledger.Cli -- gamedata | filters | league-end <league> <date> | hold … | profile …
dotnet run --project src/Ledger.Cli -- scout | caveat [add …|off|on] | snapshot <label>   # poe2scout uniques, patch caveats, frozen priors
```

Config (env or `.env`, loaded by both executables): `LEDGER_CONTACT_EMAIL` (required for any
external request), `ConnectionStrings__Ledger` (default `Host=localhost;Port=5433;...ledger`),
`Ledger__DataDir` (default `<repo>/data/raw`), `Cx__Realm` (default `poe2`),
`Ledger__RunWorkers`, `OTEL_EXPORTER_OTLP_ENDPOINT` (metrics off when unset).

## Engineering conventions

- Nullable enabled, warnings as errors, `record` value types (`ItemPath`, `HourId`, `Ratio`,
  `LeagueAge`), no static mutable state, `TimeProvider` for time, `IHttpClientFactory` with
  the standard resilience handler.
- Everything in `Ledger.Core` is pure: data in, signals out. Unit-test with synthetic series
  and golden tests on real historical slices.
- Every external HTTP client has contract tests against recorded real responses in
  `tests/fixtures/`. Parse tolerantly: unknown fields and unknown item paths must not fail
  ingestion.
- Never hardcode league names, the realm, or item IDs beyond the three anchors (Divine,
  Exalted, Chaos). Discover them from the stream.
- UTC everywhere in storage and logic; Asia/Tbilisi only at the presentation edge.
- Front end: no business logic or indicator maths in TypeScript; the API returns
  display-ready series. Keep dependencies few.
- Every user-visible string is bilingual (English default, Russian option): `dict`/`tr` in Angular, `Loc.T` in C#,
  `*.ru.ts` siblings for help content. Item, currency, base and unique names stay English. See `docs/i18n.md`.
- Secrets (Telegram token, Claude API key, contact email) via env/secret store only.
  Local values live in the gitignored `.env` (template: `.env.example`); the contact email
  is already set there as `LEDGER_CONTACT_EMAIL`.
- Structured logs with `source`, `league`, `hour`.
- LLM work uses the Claude API; look up current model IDs and SDK usage (the `claude-api`
  skill) instead of relying on memory. Store prompt, model and output for audit; daily cost cap.
- **Before claiming something works, run it against real data and show the output.**
- No look-ahead in any analysis or backtest: hour `H` is known only after `H + 1h`.

## Honesty about what the data can support

- CX history is hourly, at least an hour stale, and has no order book. It supports
  lifecycle, timing and conversion advice. It **cannot** validate market-making or
  triangular arbitrage; treat those as paper-trading experiments, not shippable strategies.
- There are five or six past leagues. That is a tiny sample: report priors with wide
  uncertainty bands, keep models to a handful of parameters, and do not tune per item.
- Buy/sell rankings show their factor breakdown and carry an "unvalidated" label until
  their historical hit rate has been measured.
- 1.0 is free-to-play with a new player base. Past curves are priors, not forecasts.
- Numbers from blogs in `docs/research.md` are mostly from RMT shops and have already been
  caught disagreeing with the data. The backfilled CX data is ground truth.

## Keeping docs current

- When a VERIFY item is resolved, edit the doc in place and add a line to the changelog in
  `docs/research.md`.
- After the 1.0 patch notes: update `docs/domain.md` (new currencies, CX unlock point,
  league/realm names, fee changes).
- Re-read GGG's developer docs once per league and keep the hard rules above in sync.
