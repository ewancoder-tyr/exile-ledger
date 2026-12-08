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
- 1.0 (patch notes read 2026-12-08, see "What 1.0.0 changed" below) adds no new orb or
  currency type by name. New items: Soul Core of Vizoma, 7 Aldur's Legacy runes, 12 lineage
  supports, 66 uniques, and an unnamed league crafting material from castle treasuries
  that replaces modifiers with locked fractured ones. Add them when the stream shows them.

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
- CX unlock point: historically the third act / cruel difficulty. 1.0 has six acts and no
  Interludes. The 1.0.0 notes say nothing about the CX unlock, its fees or its limits (the only
  CX lines are controller support and a rate-text display fix), so assume they are unchanged.
  **VERIFY in game when it unlocks in 1.0**; it decides when the advisor becomes useful for a
  slow player.
- Solo Self-Found characters cannot use the CX.

## Leagues and resets

- Each challenge league starts a **fresh economy**. Softcore and Hardcore are separate
  economies; in Hardcore the Divine has historically been cheaper in Ex because fewer
  Exalts are generated. Private leagues are separate too and appear in the CX stream.
- At 1.0 (confirmed by the 1.0.0 notes) character creation in the Early Access leagues is
  closed; those characters stay playable, and players are pointed to "Conquerors of Wraeclast"
  or "Standard". The challenge league comes in Standard (softcore), Hardcore and Solo Self-Found
  variants, plus private versions; Hardcore deaths move to softcore Conquerors of Wraeclast. The
  notes do not mention the API realm: keep discovering league names from the stream.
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
| 1.0 | **Conquerors of Wraeclast** | **2026-12-11 (PST)** | — | F2P, Acts 5–6, Duelist + Shadow, Interludes removed. The notes contain no global item-rarity or currency drop-rate change; captured castles give a faction-wide rarity bonus |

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
Chance shards, level-1 uncut gems). The 1.0.0 notes move no currency drop between campaign and
endgame (the Interludes' content was "moved elsewhere", unspecified; Beetlebite now drops in Act 2;
Rattlecage in the Trial of the Sekhemas drops an Uncut Spirit Gem the first time). **VERIFY in the
1.0 campaign** which league mechanics appear there; edit the two lists when it changes.

## What 1.0.0 changed for the market (patch notes of 2026-12-08)

Source: https://pathofexile2.com/community/post/683. Each item-level change is a row in `item_caveat`
(migration `0017_patch_1_0_0_caveats.sql`, `ledger caveat` lists them). The rest, which no single
row captures:

- **No CX, fee, gold-cost or currency drop-rate changes are listed**, and none to Divine, Exalted or
  Chaos. Past Div:Ex curves stay the prior, with the F2P caveat above.
- **Divine Orb demand at launch**: about 40 reworked or rebalanced uniques say "existing items can be
  updated with a Divine Orb". That matters mostly in Standard and Early Access, not in the fresh league.
- **Legacy copies**: many reworked uniques keep their old modifiers on existing copies ("existing items
  are not affected"). In Standard, old and new copies of one name are different items at different prices.
- **Fracturing**: Fracturing Orb now needs 4 fracturable modifiers (desecrated ones never count), and
  the new league material from castle treasuries also adds locked fractured modifiers. Expect less
  demand for Fracturing Orbs (VERIFY in the data).
- **Gems**: the Hooded One reshapes skill and support gems back into an uncut gem of the same type
  and level for gold. Respecs no longer need new uncut gems, and gold gains a use. Uncut gems are
  therefore marked `stale`: no buy calls on their early-league rise in past leagues.
- **Atlas**: the core atlas tree is now 75 points and takes about as long as the fortress pinnacle.
  League pinnacle bosses give 3 atlas points (was 6; Expedition unchanged), so league trees need more
  boss kills. Crisis fragments and Origin Cradle/Spark no longer scale with the tablet "increased
  Waystones found" modifier.
- **Waystone demand**: league commanders run maps with your troops and Waystones, a new Waystone sink.
- **Removed from drops**: Vision Runes; the Chaotic Ritual omens (Rarity, Quantity, Monsters,
  Effectiveness); the Catha's Brilliance and Brutus' Brain lineage supports; many ordinary support
  gems. Existing stock only.
- **Abyss omens**: a lower base drop chance that scales with quantity; Amanamu's Void Omens are no
  longer guaranteed.
- **Build-driven demand (direction only, VERIFY)**: two new classes (Duelist: swords; Shadow:
  daggers and traps, over 20 bases each); flasks and charms buffed (up to 6 charm slots, +1–2 on belts,
  flask passives ×2–2.5); spell gem levels cut on staves, wands and foci; critical hit chance removed
  from most of the passive tree and from jewels; two-handed martial weapons nerfed; every radius jewel
  has 30% less radius; item quality cap raised to 50%.
- **Not in the notes**: the league start hour, item-rarity changes beyond castles, and the name of the
  new crafting material.

