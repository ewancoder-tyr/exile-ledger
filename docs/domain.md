# Domain primer — the PoE2 economy for an implementer who doesn't play

## Currencies

- **Exalted Orb (Ex)**: everyday unit. Drops constantly, so its supply balloons over a
  league and it loses value.
- **Divine Orb (Div)**: the "big note" and main store of value. Div:Ex is the headline
  number of the economy.
- **Chaos Orb**: in PoE2 worth *more* than an Exalted (tens of Ex per Chaos; roughly 7–14
  Chaos per Divine in late-2026 leagues). Do not carry over PoE1 intuitions.
- **Mirror of Kalandra**: top-end item, thousands of Divines. Thinly traded; usable as a
  slow "real wealth" numeraire only with heavy smoothing.
- **Hinekora's Lock**: previews the next crafting result; a top-tier sink, second most
  valuable currency (reported as about a third of a Mirror — VERIFY).
- **Omens**: consumable crafting modifiers, mostly from Ritual. Chase omens (Whittling,
  Light, Sinistral/Dextral Erasure/Annulment, Chance) are reported at ~10–30 Div; common
  ones are fractions of a Div.
- Many other stackables trade on the CX: essences, runes, soul cores, uncut and lineage
  gems, fragments, catalysts, abyssal bones, expedition, delirium, breach items.
- 1.0 will add currencies and mechanics that are unknown until the patch notes.

## The Currency Exchange (CX)

- A server-matched **order book**. Orders fill while the player is offline; partial fills
  happen; counterparties are anonymous.
- **Market order**: take the current best ratio, instantly. **Limit order**: name a better
  ratio and wait.
- **Maximum 10 open orders** (documented for PoE1 as shared across all leagues; VERIFY for
  PoE2).
  Order slots are a scarce resource the advisor must budget.
- **Gold fee** charged on placing an order and **not refunded on cancel**. It depends on the
  item requested and the quantity. Community measurements from Feb 2025 (VERIFY in game):
  ~120 gold per Ex requested, ~160 per Chaos, ~800 per Div, ~1000 per Orb of Chance.
  Gold limits how actively anyone can trade.
- The in-game UI shows a "Market Ratio" plus Available/Competing trades (top of the book). Our data has none of that,
  only hourly digests an hour or more old. Alerts must therefore tell the user what to
  check in game ("only place this if the best ask is ≤ X").
- "Blocking order" (flipping-guide term): a large well-priced order that has to clear
  before worse-priced orders can fill. Bid just above blocking bids; undercut blocking asks
  minimally.
- CX unlock point: historically the third act / cruel difficulty. 1.0 has six acts —
  **VERIFY when it unlocks in 1.0**; it decides when the advisor becomes useful for a slow
  player.
- Solo Self-Found characters cannot use the CX.

## Leagues and resets

- Each challenge league starts a **fresh economy**. Softcore and Hardcore are separate
  economies; in Hardcore the Divine has historically been cheaper in Ex because fewer
  Exalts are generated. Private leagues are separate too and appear in the CX stream.
- At 1.0, Early Access characters are reported to move to an "Early Access" league rather
  than Standard, and Runes of Aldur and Forbidden Rites end. League names and possibly the
  API realm may change: discover them from the stream.
- Default target for advice: the softcore trade league. All leagues are ingested regardless.
- 1.0 is **free-to-play**: a much larger and less experienced player base, and likely more
  bot and RMT pressure than any earlier league.

## League timeline (PC)

Dates are from secondary sources. **The source of truth is the CX data**: the first and
last hour a league name appears with volume. Derive them and store them in `league`.

| Patch | League | Start | End | Notes |
|---|---|---|---|---|
| 0.1 | Early Access launch (Standard/Hardcore) | 2024-12-06 | 2025-04 | No challenge league; Chance Shards added to CX in 0.1.0e; 0.1.1 on 2025-01-16 |
| 0.2 | Dawn of the Hunt | 2025-04-04 | 2025-08-26 | 0.2.0g (~2025-05-01) raised rare-currency drops |
| 0.3 | Rise of the Abyssal | 2025-08-29 | 2025-12-09 | Hinekora's Lock, Desecrated mods and Abyss omens introduced; poe.ninja PoE2 economy launched 2025-09-01 |
| 0.4 | Fate of the Vaal | 2025-12-12 | 2026-05-25 | Abyss moved to core. Vaal Temple Divine exploit reported to have caused inflation and a wealth gap the league never recovered from |
| 0.5 | Runes of Aldur | 2026-05-29 | 2026-12-11 | Exploit hotfixed within hours in June; 0.5.2 (2026-06-12) big farming buff; 0.5.4b (2026-07-02) |
| 0.5.5 | Forbidden Rites (event) | 2026-09-04 | 2026-12-11 | Short fresh economy: a compressed lifecycle sample |
| 1.0 | **Conquerors of Wraeclast** | **2026-12-11 (PST)** | — | F2P, Acts 5–6, Duelist + Shadow; item-rarity changes rumored (VERIFY in patch notes) |

Confirmed from the stream: "Rise of the Abyssal" was live on 2025-12-01; "Forbidden Rites"
and "Runes of Aldur" (plus HC variants) and "Standard" on 2026-12-02.

## Trader wisdom from flipping guides (context, not rules)

- Three forms of trading: sniping mistakes, arbitrage/market-making on stable items, and
  swing trades on supply/demand shifts (size as if the whole stake can be lost).
- Good flipping items are stackable, wanted in bulk by a few wealthy buyers, not oversupplied
  in a mature league (the "Regal Orb rule"), affordable in bulk, contested by few other
  flippers, and dropped in small amounts by many players.
- Quote small trades (< 1 Div) in Ex or Chaos, since many sellers hold only a few units;
  quote bulk crafting commodities in Divines, since wealthy crafters pay in Div. Newer
  endgame players sell for Ex.
- Don't leave orders open while offline in a fast market.
- Active flipping burns gold, which comes from high-tier mapping.

## The slow player

Casual complaints cluster on endgame gear priced in many Divines, Divine scarcity, and the
feeling that "the economy is done after 3–4 weeks". The counterpoint: usable gear gets
cheap later and prices converge toward cost-to-craft.

Rules agreed with Ivan during discovery, which the advisor's campaign mode should encode:
sell valuable drops early while demand is high; keep Divines as Divines; convert spare Ex
to Div periodically; don't buy store-of-value items with small capital.

## Where things drop (loot advice)

`Ledger.Core.Analytics.DropSources` decides what the Loot page shows for a character level. The
game data's drop level is real for ordinary currency, gems, runes, soul cores and essences, but it
is a placeholder (1) for most items from a league mechanic or a boss (omens, fragments, Breach
splinters, Starlit ore, Fracturing Orb, …). Rules: the categories in `EndgameCategories` are endgame
whatever their level; a drop level above 1 is trusted; a level of 1 is trusted only for the few
ordinary level-1 drops in `LevelOneDrops` (Transmutation, Augmentation, Wisdom, Transmutation and
Chance shards, level-1 uncut gems). **VERIFY with the 1.0 patch notes**: which mechanics appear in
the campaign changes between patches; edit the two lists when it does.
