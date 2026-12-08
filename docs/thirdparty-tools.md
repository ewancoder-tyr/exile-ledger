# Third-party tools: Exiled Exchange 2 and Scalpel, checked against exile-ledger

Reviewed 2026-12-08 from the clones in `thirdparty/` (Exiled Exchange 2 at `cca30662`, 2026-09-06; Scalpel at
`ba74a03`, 2026-12-08). Both are Electron overlays that read the item under the cursor (they send Ctrl+C to the game)
and price it. Neither needs a GGG OAuth key or developer registration. How to use what stays in them:
**`docs/using-overlays.md`**.

Licences: Exiled Exchange 2 is MIT (its related-items list is vendored with the licence). Scalpel is AGPL-3.0: nothing
of its code or data is copied here, only ideas.

## 1. Cross-check: where they and we disagreed (fixed 2026-12-08)

Both tools take every currency and unique price from **poe.ninja** (`primaryValue`, in Divines). Scalpel gets it
through Exiled Exchange 2's CDN proxy (`api.exiledexchange2.dev/proxy/<league>/overviewData.json`) with direct poe.ninja
as fallback. poe.ninja's PoE2 exchange prices are built from the same official CX data we ingest, but it prices each item
on its **highest-volume pair**. So "the community's number" is poe.ninja, and that is what we compared against: our
hourly `price_hour` against our own hourly `ninja_snapshot`, one hour apart (poe.ninja lags the CX digest).

Median gap to poe.ninja (share of hours more than 20 % off), 2026-12-02..08:

| | Before | After the fix |
|---|---|---|
| Div in Ex, Forbidden Rites (113 snapshots) | 3.5 % (1 %) | 3.1 % (0 %) |
| Div in Ex, Runes of Aldur (113) | 5.2 % (1 %) | 5.2 % (3 %) |
| Chaos per Div, Forbidden Rites | **11 % (23 %)** | 1.9 % (0 %) |
| Chaos per Div, Runes of Aldur | **32 % (73 %)** | 3.0 % (5 %) |
| Div in Ex, Standard (19) | **17.5 % (47 %)** | 10 % (37 %) |
| Chaos per Div, Standard | **41 % (79 %)** | 5.2 % (26 %) |
| Div in Ex, permanent Hardcore (11) | ×5 | ×3: a ghost market, see below |

Other checks, all consistent:

- **CX item list.** Every item in Scalpel's `bulk-exchange-ids-poe2.json` (755) and EE2's `tradeTag` list (730) is in
  our `item` table, except 62 "Legacy of <unique>" runes. Those are on the trade site's bulk exchange but in neither the
  CX stream nor poe.ninja.
- **Unique prices.** Ours are poe.ninja (hourly snapshots) plus poe2scout (cheapest listing, daily); theirs are poe.ninja.
- **Display.** Both show Divines from 1 Div up and Exalted below, like we do.

### 1a. Anchor rates (Pricer.Rates)

`Pricer.Rates` took the **direct** Div|Ex and Chaos|Ex VWAPs whenever they traded at all, however thin, and derived
Chaos:Div as their quotient. Where the liquid market is a different side of the triangle, one stray fill set the rate:

```
Standard, 2026-12-08 17:00
  Divine|Chaos   6,671 Div traded at 5.8 Chaos   (band 5–7)      <- the real market
  Divine|Exalted    82 Div traded at 2,457 Ex     (band 901–5000) <- what we used
```

poe.ninja said 1206 Ex and 6.3 Chaos per Divine; we said 2457 Ex and 9.8 Chaos. Over the whole history (every hour
where all three anchor pairs traded), the direct Div|Ex disagreed with the Div|Chaos × Chaos|Ex triangle:

| League | Hours | Median gap | Hours > 25 % apart | Hours where direct Div\|Ex is the thinner side |
|---|---|---|---|---|
| Standard | 16,939 | 17 % | **42 %** | 83 % |
| Runes of Aldur | 4,604 | 7 % | 16 % | 90 % |
| Fate of the Vaal | 3,930 | 7 % | 11 % | 75 % |
| Dawn of the Hunt | 3,433 | 4 % | 9 % | 72 % |
| Rise of the Abyssal | 2,417 | 6 % | 5 % | 60 % |
| Forbidden Rites | 2,255 | 6 % | 4 % | 97 % |
| HC Fate of the Vaal | 3,400 | 15 % | 35 % | 37 % |
| HC Forbidden Rites | 1,946 | 10 % | 22 % | 89 % |

**Fix (done):**
1. The three anchor pairs are weighted by the Divines each traded and solved as a least-squares fit on log rates.
2. The previous hour's rates join that fit at a weight of 25 Div. That is negligible in a liquid hour, but it keeps a ghost market from jerking the rate.
3. Then `derive --full` rebuilt history (about a minute). Migration `0018_rederive_anchor_rates.sql` clears
   `derive_state`, so any other database (production) rebuilds the same way on its next start.

Effect on the advice:
- Softcore lifecycle priors moved a median 0.6 %.
- 0.7 % of item/phase moves changed direction class, mostly Chaos.
- Exalted's priors did not move.
- Snapshots of both states: `data/snapshots/2026-12-08-{pre,post}-anchor-fix`.

What is left:
- **Standard.** Div|Ex still has hours with huge, mistyped fills (1,423 Div at a 100–5,000 Ex band), and the hourly VWAP
  follows them. poe.ninja smooths over a longer window.
- **Permanent Hardcore.** A few Divines an hour change hands at 1:100 Ex and 1:10 Chaos, which puts the Divine at about
  100–300 Ex; poe.ninja's 509 rests on 1.8 Div of volume. Neither number means much, and the advice never targets that
  league.

### 1b. Drop-check thresholds (DropCheck)

Checked against the PoE2 affix ladders (repoe-fork, the same source as our `game_base`):

| Signal | Old (good / strong) | Real ladder | Problem |
|---|---|---|---|
| % increased Critical Hit Chance | 30 / 45 | top tier 35–38 | "strong" could never fire |
| % increased Rarity of Items found | 20 / 30 | 16–19 per line | never fired on one line |
| % increased Energy Shield | 80 / 110 | top tier 101–110 | "strong" only on a perfect T1 |
| + to maximum Life | 70 / 100 | rings top at 100–119, body armours at 200–214 | blind to the slot |
| % increased Spell Damage | 60 / 100 | 119 one-hand, 238 staff, ≤ 30 elsewhere | blind to the slot |

**Fix (done):** `ModTierSync` downloads `mods.json` and `mods_by_base.json` daily and builds one ladder per modifier
line per base tag set. A pasted item's explicit modifiers get their tier on that base, T1 = best, the same convention
both tools use.

How a modifier counts now:
- **Strong:** one of the two best tiers.
- **Good:** the top third of its ladder.
- **Fallback:** the fixed numbers apply only when the base is unknown, corrected to 25/33 (crit), 15/18 (rarity),
  80/92 (% ES) and 75/105 (spell damage).

Example:
- **Pasted:** a Cryptic Crown with 36 % crit chance and +190 life.
- **Before:** the crit counted only as "good", since the old "strong" bar of 45 % cannot roll.
- **Now:** "T1/5 36% increased Critical Hit Chance; T1/10 +190 to maximum Life; T1/8 +42% to Fire Resistance".

## 2. What was brought into exile-ledger (2026-12-08)

The rules for what could be ported:
- No overlay.
- Nothing that needs a GGG API key.
- Nothing from `/api/trade2` (hard rule 2). Both tools call the undocumented trade API; EE2's data builder even scrapes
  it through a Cloudflare bypass.
- The clipboard, screen-reading and key-injection parts stay in the tools.

| Feature (from) | Where it is now |
|---|---|
| Modifier tiers (both) | Loot price check and Find: tiers read from the game data, and the drop verdict counts by tier |
| Stack value (EE2) | Price check and Find: "your stack of 3 ≈ 2.8 Div · a full stack of 10 ≈ 9.2 Div" |
| Volume per hour and the main pair (both, from poe.ninja) | Find: "Trades ≈ 351 an hour on the exchange, mostly against Chaos Orb (41%): ask in Chaos Orb to sell fastest". The item page already listed every quote with its 24 h volume. |
| Related items (EE2 `item-drop.json`) | Find: a "Related items" table (leads to / comes from / goes with) with our price and verdict for each |
| Unidentified unique resolver (both) | Price check and Find: an unidentified unique lists every unique on its base, most valuable first |
| Economy audit (Scalpel) | Loot page: a lower bound per filter tier in Div (level default when empty), with a live preview of what each tier holds before you download or install |
| Stash-search regex (Scalpel, via poe.re) | Decide page: a "Stash search text" button for the current list (verdict, kind, only what I hold). It builds the shortest fragments that no other item name, modifier line or common property text contains, packed into strings of at most 250 characters. You paste them yourself. |

Not moved:
- **Overlay and input features:** hotkey price check on hover, chat macros, stash scroll, timers, image strips,
  whiteboard, cheat sheets, XP tracker, streamer mode.
- **Scalpel's filter editor:** it edits the active filter file in game.
- **Live trade-site listings:** they come from trade2.
- **EE2's map-check danger lists:** they are personal tags with no community defaults to port.
- **poeprices.info rare predictions:** an outside ML service, off by default in EE2.
