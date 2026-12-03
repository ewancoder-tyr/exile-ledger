# Report 1 — CX semantics on the full backfill

Generated 2026-12-03 11:46 UTC from `market_hour` / `price_hour` (private leagues excluded).

## Coverage
- Hours stored: 17439, missing: 0, error: 0; range 2024-12-06 20:00:00+00:00 .. 2026-12-03 10:00:00+00:00.
- Raw size: 20.86 GiB JSON, 1.07 GiB zstd.

## Semantics checks
| Check | Count | Share |
|---|---|---|
| market-hour rows | 26341192 | |
| zero-volume rows | 7177064 | 27.25% |
| traded rows | 19164128 | |
| VWAP (vol ratio) inside the executed band | 19164128 | 100.00% of traded |
| zero-width band (single price) | 8385662 | 43.76% of traded |
| untraded rows with listed stock | 6997878 | 97.50% of untraded |
| untraded rows with a non-zero ratio | 0 | 0.00% of untraded |
| rows with lowest_stock > highest_stock | 0 | 0.00% |

## Band width by liquidity (5% sample of priced item-hours)
| liq    |      count |   50% |   90% |
|:-------|-----------:|------:|------:|
| <0.1   |  78674.000 | 0.000 | 1.200 |
| 0.1-1  | 106433.000 | 0.000 | 1.934 |
| 1-10   | 137926.000 | 0.011 | 1.574 |
| 10-100 |  92271.000 | 0.375 | 1.338 |
| >100   |  84796.000 | 0.263 | 0.893 |

![band width](01-band-width.png)

## Still open
- Publication delay: measure from `raw_hour.fetched_at - (hour + 1h)` once the live tail has run for some days.
- Stock definition (total book vs best level): needs a reading in the in-game UI.
