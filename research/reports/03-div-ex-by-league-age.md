# Report 3 — Div:Ex by league age

Generated 2026-12-03 11:46 UTC. Challenge/event leagues only; age from `coalesce(start_utc, first_hour)`.
This envelope (not a fitted formula) is the prior for 1.0. Few leagues: read ranges, not significance.

## Div:Ex at day N (24h rolling median)
|                                  |   1 |   3 |   7 |   14 |   30 |   60 |   90 |
|:---------------------------------|----:|----:|----:|-----:|-----:|-----:|-----:|
| (False, 'Dawn of the Hunt')      |  27 |  40 |  51 |   93 |  164 |  516 | 1511 |
| (False, 'Fate of the Vaal')      |  66 | 102 | 146 |  371 |  380 |  307 |  246 |
| (False, 'Forbidden Rites')       |  54 | 107 | 262 |  445 |  673 |  701 |  nan |
| (False, 'Rise of the Abyssal')   |  54 | 103 |  79 |  144 |  402 | 1754 | 2184 |
| (False, 'Runes of Aldur')        |  43 |  66 |  87 |  130 |  413 |  426 |  368 |
| (True, 'HC Dawn of the Hunt')    |  11 |  29 |  29 |   42 |   71 |   80 |  133 |
| (True, 'HC Fate of the Vaal')    |  47 |  76 |  75 |  104 |  246 |   79 |  107 |
| (True, 'HC Forbidden Rites')     |  43 |  70 | 108 |  203 |  319 |  415 |  nan |
| (True, 'HC Rise of the Abyssal') |  35 |  62 |  81 |   99 |   96 |  211 |  204 |
| (True, 'HC Runes of Aldur')      |  28 |  50 |  62 |   76 |  164 |  331 |  302 |

![div ex](03-div-ex-by-age.png)
