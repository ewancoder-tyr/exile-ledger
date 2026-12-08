# Using Exiled Exchange 2, Scalpel and PoE Overlay II next to exile-ledger

**The player-facing version of this guide is on the site: Help → "Tools next to this site" (`/help#tools`), in English and
Russian, from `web/src/app/help/tools.ts` and `tools.ru.ts`.** Edit those first; this file keeps the reasoning.

The features below stay in the overlay tools because they need the game window, the clipboard, the local filter
file or the trade site's live listings. Everything else they do now lives in exile-ledger (`docs/thirdparty-tools.md`
§2). Written 2026-12-08 from the tools' source (EE2 0.16.x, Scalpel 1.0.8) and PoE Overlay II's site (1.71.0):
**re-check the hotkeys after their 1.0 updates**.

## Who answers what

| Question | Use |
|---|---|
| Buy, sell now, hold or vendor, and when in the league? | **exile-ledger** (Today, Decide, Find) |
| What is this currency or exchange item worth, and how fast does it trade? | **exile-ledger** (Find, Loot price check) |
| What is *this exact rare / this unique roll* listed for right now? | **Exiled Exchange 2** price check (or Scalpel's) |
| Which of my modifiers matter for the price? | exile-ledger shows tiers; the overlay lets you toggle them and see listings |
| Why did my filter show or hide this drop, and change that? | **Scalpel** filter editor |
| Find items in my stash | exile-ledger's "Stash search text" (sell lists), Scalpel/EE2 saved searches (anything else) |
| Chat shortcuts, timers, cheat sheets | the overlays |

If an overlay and exile-ledger disagree on a **currency** price:
- Both read poe.ninja or the same CX data, so the gap is time. The overlay is live-ish: poe.ninja refreshes in under
  30 minutes. Ours is the last published CX hour, 1–2 hours old.
- Use the overlay for the price, ours for the decision.

On **uniques and rares**, the overlay's live listings are better than any number we have.

## Exiled Exchange 2: price checking with live listings

**Install (Linux):**
- Use the AppImage from https://github.com/Kvan7/Exiled-Exchange-2/releases. Only that page and
  kvan7.github.io are official.
- Run PoE2 **windowed or borderless windowed**, not exclusive fullscreen.
- It hooks keys through X11; on Wayland it works through XWayland. `--no-overlay` gives a browser-only mode if the
  overlay misbehaves.
- Config lives in `~/.config/exiled-exchange-2/apt-data/config.json`.

**First run:**
1. Start EE2, then PoE2, and wait for the "attached" banner.
2. Open settings with `Shift+Space` → settings.
3. **At 1.0, pick the league by hand.** If the saved league disappears, it picks the third league in the list, which
   may not be yours.
4. Check that the window title is "Path of Exile 2".
5. Set the core currency to Exalted (the default).

**Price check: hover an item, hold `Ctrl` and tap `D`.**
- The window stays while `Ctrl` is held. `Ctrl+Alt+D` opens it pinned.
- **Rares:** every modifier is a filter you can tick or untick.
  1. Untick what buyers don't pay for (flat attributes, light radius, minor resistances).
  2. Keep the near-max numbers.
  3. Search again. A range that is too wide shows cheaper, worse items; one too narrow shows nothing.
- **Listing type:** keep "Instant buyout" as the listing type. Those are the prices you can actually buy at without
  whispering. A seller asking far below everyone else is often bait.
- **"Likely price fixed":** the listings are troll prices (many listings, almost none priced in real currency).
  Ignore the cheapest few.
- **Uniques:** the poe.ninja price and the live listings show side by side. Rolls matter: compare like for like.
- **Exchange items:** it shows the bulk exchange quoted in Divine, Exalted and Chaos. Use it as a sanity check
  against exile-ledger, then place the order on the in-game Currency Exchange yourself.

**Selling:**
1. Price-check your own item.
2. Find the cheapest *comparable* instant-buyout listing.
3. List yours slightly under it in your Merchant tab.

exile-ledger's Find tells you first whether it is worth the effort ("Worth a player trade" vs "Vendor").

**Worth binding (all unbound by default):**
- **Item check:** modifier tiers plus wiki and poe2db links.
- **Stash search presets:** each saved search string gets a hotkey. The defaults cover map rolling and dump-tab sorting.

**Defaults to know:**
- **`F9` = /exit**, which logs you out to character select. Rebind it if F9 means something else to you.
- `F5` = /hideout.
- `Ctrl+mouse wheel` switches stash tabs.

**If listings fail to load:**
- Cloudflare wants a CAPTCHA. Turn on the built-in browser in settings and solve it there.
- Private leagues need you signed in to pathofexile.com in that browser.

## Scalpel: loot filter editing

**Install (Arch):**
- `paru -S scalpel-poe-bin` (an AppImage; needs `fuse2`). The wrapper forces X11/XWayland.
- Linux support is "best effort", tested on GNOME and Hyprland.
- Config lives in `~/.config/Scalpel/`.

**First run (onboarding):**
1. Choose PoE2.
2. Point it at the filter folder. Under Proton that is
   `~/.local/share/Steam/steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents/My Games/Path of Exile 2`.
3. Pick the filter (see "Which filter" below).
4. Set the hotkeys.
5. Skip the trade login: you only need it for complex rare searches.

**Filter editor: hover a drop and press `Ctrl+D`.**
- It shows which filter block caught the item. Move the base one tier up or down, or hide it, and Scalpel reloads the
  filter in game.
- This is the quickest way to stop seeing junk you keep walking past, or to start seeing a base you want.
- **Checkpoints** let you undo a bad session of edits.

**Economy audit** (bind `openAudit`, or open it from a tier block):
- It retiers a whole block's bases by current poe.ninja prices with one slider.
- Run it from about day 3 of the league, then weekly, on the currency and unique blocks.

**Online filter sync:**
- Use this if you build your filter on FilterBlade.
- It keeps FilterBlade's updates and replays your Scalpel edits on top.

**Regex** (bind `openRegex`):
- Waystone, tablet, relic and vendor-search strings from poe.re, for rolling waystones and finding mods.
- For the "what to sell" lists, use exile-ledger's Decide → "Stash search text" instead: it knows the verdicts.

**Also:**
- "View in wiki / poe2db / poe.ninja" hotkeys.
- Chat macros (onboarding suggests `Ctrl+H` for /hideout).
- Cheat sheets, including a PoE2 levelling-guide prefab.

### Which filter: exile-ledger's or Scalpel's

exile-ledger's generated filter is a value layer (beams on what is worth money today, by our prices) in front of
NeverSink's filter. Scalpel edits whatever file the game uses. Regenerating ours overwrites Scalpel's edits, and the
other way round. Pick one per phase:

- **Campaign and the first week: exile-ledger's filter.** Prices change daily, so regenerate daily: Loot → Install, or
  Download. Use Scalpel's `Ctrl+D` only to *inspect* why something showed. Edits last until the next regenerate.
- **From about week 2, when prices have settled: Scalpel's filter.** Use NeverSink or FilterBlade with online sync,
  your edits, and an economy audit weekly. Stop regenerating ours.
- **Both at once (if the app runs on the gaming machine):**
  1. Let Scalpel edit the NeverSink file.
  2. Point exile-ledger's base at it with `Ledger__BaseFilterPath`.
  3. Select exile-ledger's output (`Ledger__FilterOutputPath`) in game.
  4. After a Scalpel edit, press Install on the Loot page to merge it.

  Scalpel's in-game "reload" then shows the base, not the merged file, until you install.

The Loot page's **Highlight tiers** box is the same idea as the economy audit, applied to exile-ledger's value layer.
Raise a tier's lower bound when too much beams; the preview shows what moves before you download.

## PoE Overlay II: Windows only

- **What it is.** The PoE2 build of PoE Overlay, by Kyusung4698 (poeoverlay.com). It is distributed through Overwolf or as
  a standalone Windows installer. It is free with ads (Premium removes them) and closed source.
- **Platforms.** Its FAQ says it supports Windows only: neither version runs on Linux, Steam Deck or macOS. **It will not
  run on Ivan's Arch setup**, so use Exiled Exchange 2 there.
- **Its draw: "Evaluate".**
  - For rares, an estimated price range with a reliability rating and the modifiers that move it, from its own model
    trained on sales.
  - For currency, the live Currency Exchange rate.
  - For uniques, a match to their exact version.
  - It also works in maps and on items linked in chat.
  - The default hotkeys are not published; look them up in its settings.
- **Other features:**
  - A market panel: Shift+Alt+click an item you own, in town or hideout.
  - A campaign guide.
  - A stash tracker.
  - A service board.
- **Sign-in.** None is needed to price check. A read-only PoE account link is needed only for private leagues.

## One overlay or two?

Running both works, but **they both want `Ctrl+D`** (EE2: price check; Scalpel: filter editor). Either:
- keep both: Scalpel keeps `Ctrl+D` and `Ctrl+A`, and EE2's price check moves to e.g. hold `Alt` + `D`; or
- run only EE2 during the campaign (pricing matters most, the filter is ours), and add Scalpel when you switch to
  Scalpel's filter.

Both are long-standing community overlays (EE2 is a fork of Awakened PoE Trade); their macros send one action per key
press. Using them is your call under GGG's terms. Our own rule against the trade API (CLAUDE.md, hard rule 2) is about
what exile-ledger calls, not about which tools you run.
