# Data sources

## 1. Official CX history API — primary source of truth

```
GET https://web.poecdn.com/api/currency-exchange/poe2/<id>
  id = unix timestamp of an hour start (UTC)
```

Public, no auth. Served through Akamai. Other realms: omit `poe2` for PoE1 PC, `xbox`,
`sony`. Re-check the realm segment at 1.0.

### Verified by live probing on 2026-12-02 (fixtures in `tests/fixtures/cx/`)

**Paging**
- Hour `H` returns the digest for `[H, H+3600)` with `next_change_id = H + 3600`.
  (The original spec said `next_change_id` equals the hour sent. It does not.)
- The in-progress hour returns **HTTP 404** with body
  `{"next_change_id": <same id>, "markets": []}`. That is the head signal.
- Hour `H` was available by `H+1h+14min` at the latest (only one observation; measure the
  real publication delay during tail mode).
- Calling **without an id returns a 302 to the same URL**. Always pass an id.
- First hour: `1733515200` (2024-12-06 20:00 UTC), `markets` empty.
- Roughly 17,400 hours exist as of 2026-12-03.

**Transport**
- `Cache-Control: max-age=31536000` on 200 responses: hours are immutable. Store once,
  never re-fetch.
- The 404 at the head carries the same one-year `max-age`. **VERIFY** that the CDN does not
  keep serving a cached 404 after the hour is published. Until confirmed, do not request an
  hour before `H + 1h + 5min`, and if a 404 persists past `H + 2h`, log it loudly.
- gzip supported (`Accept-Encoding: gzip`). No `X-Rate-Limit-*` headers are sent (CDN).
  Backfill at about 1 request/second, single connection; back off on any 429/5xx.
- Size: about 0.8 MB/hour (Dec 2025) to 1.5 MB/hour (Dec 2026) uncompressed, so the full
  history is roughly 10–15 GB raw and around 1–2 GB as zstd. Backfill takes about 5 hours.

**Shape**
```json
{ "next_change_id": 1796245200,
  "markets": [
    { "league": "Forbidden Rites",
      "market_id": "<A path>|<B path>",
      "market_pair": ["<A path>", "<B path>"],
      "volume_traded": { "<A>": int, "<B>": int },
      "lowest_stock":  { "<A>": int, "<B>": int },
      "highest_stock": { "<A>": int, "<B>": int },
      "lowest_ratio":  { "<A>": int, "<B>": int },
      "highest_ratio": { "<A>": int, "<B>": int } } ] }
```
All eight keys were present on every market in the sampled hours.

**Semantics (first pass from three hours; confirm on the full backfill)**
- A ratio `{A: a, B: b}` means `a` of A trades for `b` of B. "Lowest/highest" orders by
  `a / b`. Example, Divine|Exalted in Forbidden Rites: lowest `{1, 478}`, highest
  `{1, 362}`. Do not rely on the names: compute `b/a` for both and take min and max.
- `volume_traded` is the units of each side exchanged in the hour (verified 2026-12-03: not
  cumulative, and not a rolling 24h sum: Div|Ex volume in Standard swings 21k→51k Div within a
  day with a clear daily cycle peaking ~15:00 UTC). `vol_B / vol_A` fell
  inside the ratio band on **all** 730 traded markets in one hour, so it is the hourly VWAP.
- **The ratio band is the range of executed prices, not a bid/ask spread.** In one hour of
  Forbidden Rites, 52% of traded markets had a zero-width band (one price) while a quarter
  were wider than 54% of mid. Even Divine|Exalted, the most liquid pair, spanned 362–478.
  The band edges are outliers (careless market orders). Use VWAP as the price; treat the
  band as a noise/dispersion feature only.
- Markets with zero volume are still listed (about 25% of rows) with non-zero stock and
  zero ratios. So `lowest_stock`/`highest_stock` look like the min/max total listed quantity
  of each side during the hour: a depth proxy available even without trades. **VERIFY** the
  exact definition (total book vs. best level) against what the in-game UI shows.
- Pair orientation is not canonical: Divine, Exalted and Chaos each appear as first or
  second element depending on the market. Canonicalize on ingest (`item`, `quote`) and keep
  the raw order in the raw blob only. **Rule implemented** (`Ledger.Core.Canonical`): the
  side with the better quote priority is the quote — Exalted > Chaos > Divine > anything
  else; between two non-anchor items the ordinally smaller path is the quote. So Div|Ex is
  "Divine in Ex", Div|Chaos is "Divine in Chaos", Chaos|Ex is "Chaos in Ex". `lo_*`/`hi_*` are
  re-ordered by quote-per-item price, never trusted from the API's naming.
- **Anchor rates** (`Pricer.Rates`, 2026-12-08): Div:Ex and Chaos:Ex come from all three anchor pairs (Div|Ex,
  Chaos|Ex, Div|Chaos), weighted by the Divines each traded, as a least-squares fit on log rates, plus the previous
  hour's rates at a weight of 25 Div. The direct pair alone was often the thin side of the triangle (Standard: 83 % of
  hours; Forbidden Rites: 97 %) and one stray fill moved the rate 2× (docs/thirdparty-tools.md §1a). Permanent
  Hardcore stays unreliable: a few Divines an hour at 100 or 1000 Ex; poe.ninja's number there is no better.
- Most markets quote against Exalted, Divine or Chaos, but about 5% of rows in the main
  league pair two other items. Pricing must walk a graph, not assume a fixed quote.
- One stream carries **all leagues**, including **private leagues** (names ending in
  `(PL<digits>)`). Flag them and exclude them from analytics.
- Leagues seen on 2026-12-02: Forbidden Rites, Runes of Aldur, Standard, HC Forbidden Rites,
  HC Runes of Aldur, plus private leagues. On 2025-12-01: Rise of the Abyssal, Standard,
  HC Rise of the Abyssal.

**Anchor item paths (confirmed by cross-rates)**
- `Metadata/Items/Currency/CurrencyModValues` — Divine Orb
- `Metadata/Items/Currency/CurrencyAddModToRare` — Exalted Orb
- `Metadata/Items/Currency/CurrencyRerollRare` — Chaos Orb

Path prefixes seen: `Currency`, `SoulCores`, `Gems`, `Gem`, `Pinnacle`, `MapFragments`,
`Expedition`, `Ultimatum`. 555 distinct items in one recent hour.

**Reference snapshot, hour 1796241600 (2026-12-02 20:00 UTC)**

| League | Div in Ex (VWAP) | Band | Chaos per Div |
|---|---|---|---|
| Forbidden Rites | 415 | 362–478 | 12–14 |
| Runes of Aldur | 506 | 402–600 | 7–9 |
| Standard | 303 | 190–500 | 2–3 |

These already disagree with several blog numbers in `research.md` (for example the claimed
~740 Ex per Divine in Forbidden Rites in October). Trust the data.

### Backfill requirements
- Resumable from a checkpoint; idempotent; one hour = one raw file + one `raw_hour` row
  with sha256. Store the exact response bytes (compressed), then normalize from the file.
- A missing or failed hour is recorded explicitly, never skipped silently.
- Done when every hour from `1733515200` to the head is stored or logged as missing, and
  normalization can be re-run from raw files alone.

## 2. poe.ninja — near-real-time complement

- Docs: `https://poe.ninja/docs/api`.
- `GET /poe2/api/economy/leagues` — verified 2026-12-02; returns
  `[{"id","name"}]`, current leagues first.
- `GET /poe2/api/economy/exchange/current/overview?league=&type=` with types Currency,
  Fragments, Abyss, UncutGems, LineageSupportGems, Essences, SoulCores, Idols, Runes,
  Ritual, Expedition, Delirium, Breach, Verisium (re-read the docs for 1.0 additions).
- Its PoE2 economy is built from the same CX data, so it is a convenience and a cross-check,
  not an independent or fresher source. **VERIFY** whether it is ever ahead of the official
  hourly digest before investing in it; if not, poll hourly rather than every 10–15 min.
- Line fields: `id, primaryValue, volumePrimaryValue, maxVolumeCurrency, maxVolumeRate,
  sparkline`; core: `primary, secondary, rates, items`. `core.items` maps IDs to names.
- `GET /poe2/api/economy/stash/current/item/overview?league=&type=` covers uniques, which
  CX does not trade. Documented types (2026-12-03): UniqueWeapons, UniqueArmours,
  UniqueAccessories, UniqueFlasks, UniqueCharms, UniqueJewels, UniqueSanctumRelics,
  UniqueTablets, PrecursorTablets. Line fields: `id, itemId, detailsId, name, baseType,
  variant, category, primaryValue, listingCount, corrupted, levelRequired, icon, sparkLine
  {data[7], totalChange %}` plus modifier text; `core.primary` = `divine`. poe.ninja
  estimates these from the official trade site's listings: a price on fewer than 5 listings
  is treated as suspect. Implemented: hourly snapshots in `ninja_item_snapshot` (bulky
  modifier fields dropped) for the first two leagues the leagues endpoint lists. They are
  our only history for item prices, since poe.ninja has no history endpoint. Its `BaseType` item overview (bases by item
  level) is listed for PoE1 only (checked 2026-12-04): there is no documented price source for PoE2 non-unique gear. **Re-check at 1.0 launch** (poe.ninja docs and GGG's public stash API, also PoE1 only today): either one appearing would give live base prices. They feed the
  Loot page, the price check, the generated loot filter and the Uniques page.
- Responses are cached about 5 minutes. PoE2 item (unique) prices are recalculated far less often than that: in 29 hourly snapshots (2026-12-03 15:00 to 2026-12-04 13:00 UTC) values changed once, at about 16:00 UTC, for 158 of 741 uniques. Treat them as roughly daily; the Uniques page charts poe2scout's daily history instead of our snapshots.
- No SLA, no history endpoint, no numeric rate limit. Conditional requests (ETag),
  tolerant parsing, contract tests. Builds/profiles endpoints are off limits.

- **PoE1 economy data dumps** (checked 2026-12-04): `GET /poe1/api/data/dumps` lists past leagues;
  `/poe1/api/data/dumps/dump?name=<league>` is a zip (20–110 MB) of semicolon CSVs, one row per item per day:
  `League;Date;Id;Type;Name;BaseType;Variant;Links;Value;Confidence` (Value in Chaos) and a currency CSV
  (`Get;Pay;Value`, e.g. Divine Orb per Chaos Orb). `Type=BaseType` rows carry no item level; ids are stable and the
  documented PoE1 BaseType overview maps them (`levelRequired` = item level, `itemType`). Licence CC BY-SA 3.0
  (attribute poe.ninja). No PoE2 dumps (`/poe2/api/data/dumps` is 404). Used once, offline, by
  `research/poe1_bases.py` (report 4) for the base-lifecycle prior; not ingested.

## 3. poe2scout

Researched 2026-12-03 (19 polite requests; samples were kept in the session scratchpad, not in the repo).

- API `https://api.poe2scout.com` (OpenAPI at `/openapi/v1.json`), PascalCase JSON, no key, behind Cloudflare.
  README asks for a User-Agent with contact for sustained use. A 60 requests/min per-IP limiter is defined in code.
- `GET /poe2/Leagues`; `GET /poe2/Leagues/{league}/Items` (whole catalogue, 467 uniques, `ItemId` stable across
  leagues); `GET /poe2/Leagues/{league}/Items/{itemId}/DailyStatsHistory?dayCount=400` returns a whole past
  league's daily OHLC + average (Exalted) and `Volume` (sum of listing counts) in one request;
  `.../History?logCount=1000&endTime=` gives 6-hour bins. No bulk export.
- Coverage (SC): Dawn of the Hunt 387 uniques, Rise of the Abyssal 388, Fate of the Vaal 401 (full daily ranges),
  Runes of Aldur 449 and Forbidden Rites 448 with large gaps. Starts 1–2 days after launch.
- **Provenance: their worker searches GGG's trade site (`/api/trade2`) and logs the cheapest single listing.** So it
  is asking prices, not sales, easy to distort by troll listings, and it is trade2-derived data (we would never
  call trade2 ourselves; poe.ninja's unique prices are also listing-based). Ivan decided (2026-12-04) to keep it
  current: the host's ScoutWorker syncs daily (see "Keeping data current" below). First backfill was ~2,100 requests.
## 3a. Keeping data current (no holes after downtime)

Decided 2026-12-04 (Ivan): every source updates itself, and after any downtime the host fills in what it missed as if
it had been running. Each run is recorded in `sync_state`; `/api/health/data` and the dashboard's Data health page
(`/data`, header badge when a source falls behind) show newest data, last runs, holes and errors per source.

| Source | Cadence | After downtime |
|---|---|---|
| Official CX history | hourly (CxTailWorker) | every run walks from the first hour and fetches each hour not stored, failed ones included: all missed hours come back |
| Derived tables, advice log, backtest | after new CX hours; backtest daily | derive also runs once after every start |
| poe.ninja exchange + unique snapshots | hourly (NinjaWorker) | **cannot be filled**: poe.ninja has no history. Unique prices for those days come from poe2scout; currency from CX |
| poe2scout unique days | checked hourly, synced when the last sync is 20 h old (ScoutWorker) | each item asks only for the days since its last fetch (`scout_item_sync`) plus 3 days overlap; new items get their whole history; an ended league is fetched once more 2 days after its end, then never again |
| Game data, filter bases | daily | latest state only, nothing to fill |

The advice log records what the app advised each hour; hours the app was down have no record (that is the honest
live track record; the backtest covers the past).

- **Modifier tiers** (`ModTierSync`, 2026-12-08): `mods.json` and `mods_by_base.json` from the same repoe-fork export,
  downloaded at most daily with `base_items.json`, reduced to one ladder per modifier line and base tag set
  (`<DataDir>/gamedata/<date>/mod_tiers.json.zst`, ~25 KB; 1,793 bases, 879 ladders). Pasted items' explicit modifiers
  are read against it (T1 = best). Copy of 2026-12-08 in `tests/fixtures/gamedata/`.
- **Related items**: Exiled Exchange 2's `item-drop.json` (MIT), vendored as `src/Ledger.App/Data/related-items.json`
  with its licence. Refresh by hand from upstream after 1.0 (new bosses, keys and league items).

## 4. Item metadata mapping

- **Implemented 2026-12-03 (`ledger gamedata`, and hourly in the host):** the community export
  of the game's data files, RePoE fork PoE2 build, `https://repoe-fork.github.io/poe2/base_items.json`:
  metadata path → `name, item_class, drop_level, tags`. It covered all 705 CX items. It sets
  `item.name`, `item_class` and `drop_level`, and turns `item.category` into a game group
  (Omens, Essences, Runes, Soul Cores, Lineage Gems, …, `Ledger.Core.ItemGroups`); the CX folder
  name is kept in `tags.cx_category`. Loaded into `game_base`, downloaded at most once a day,
  raw copy under `data/raw/gamedata/<date>/`. The poe.ninja mapper below no longer overwrites
  these names. Base drop levels also drive the Loot page's level filter.

- Need `path → {name, category, tags}`. Sources in order of preference: poe.ninja
  `core.items`, poe2db.tw item pages (they show `Metadata/Items/...`), community game-data
  exports.
- Implemented (`ledger names`, hourly in the host): poe.ninja item `image` URLs are
  `/gen/image/<base64url JSON>/<hash>/<file>.png`; the JSON's `f` field is the art path
  (`2DItems/Currency/CurrencyModValues`), whose leaf usually equals the CX metadata leaf.
  Tiers share art (Exalted / Greater / Perfect Exalted), so a leaf maps to the single
  un-prefixed name; otherwise it stays unmapped. Unmapped items display a humanized leaf
  ("CurrencyGreaterEssenceMana" → "Greater Essence Mana"). Coverage is partial (essences,
  uncut gems, retired items); `ledger unmapped` lists the rest.
- Unknown paths are expected at 1.0. Store and analyze them by path, mark them unmapped,
  and report them. Never drop a row because the item is unknown.

## 5. Not available / not allowed

- Public Stash API and account stash/character endpoints: PoE1 only. Holdings are entered
  by hand (Telegram command or CLI).
- OAuth app registration: GGG states it cannot process new applications. Design for zero
  credentials.
- Trade-site API (`/api/trade2`): undocumented, not used.

## 6. Text sources (signals, never truth)

1. Official patch notes, hotfix notes and announcements (pathofexile.com forum). Highest
   value: drop-rate changes, crafting changes, exploit fixes, new currencies.
2. Established community sites: poe2db, Maxroll, Mobalytics, the PoE2 wiki.
3. Community discussion: Reddit r/PathOfExile2 (official API, within its terms), official
   forums. Sentiment and early exploit reports.
4. Shop blogs: not ingested. They are RMT-adjacent and their numbers have proven unreliable.

Respect robots.txt and site terms, cache aggressively, store URL, fetch time, hash and
extracted text. For launch week only source 1 is needed, and it can be handled by hand.

## 7. Reference URLs

- GGG API reference: https://www.pathofexile.com/developer/docs/reference
- GGG API policies: https://www.pathofexile.com/developer/docs
- GGG OAuth/scopes: https://www.pathofexile.com/developer/docs/authorization
- Official CX history (PoE2): https://web.poecdn.com/api/currency-exchange/poe2
- poe.ninja API docs: https://poe.ninja/docs/api
- poe2scout: https://github.com/poe2scout/poe2scout , https://api.poe2scout.com/swagger
- poe2db (items, metadata paths, leagues): https://poe2db.tw
- PoE2 wiki, Currency exchange: https://www.poe2wiki.net/wiki/Currency_exchange
- Mobalytics, currency flipping: https://mobalytics.gg/poe-2/guides/currency-flipping
- Maxroll, flipping with the CX: https://maxroll.gg/poe2/resources/flipping-with-the-currency-exchange
- Mobalytics, league start gearing: https://mobalytics.gg/poe-2/guides/league-start-gearing-guide
- Lightweight Charts: https://github.com/tradingview/lightweight-charts
