import type { ToolsHelp } from './help.types';
import { TOOLS_RU } from './tools.ru';
import { dict } from '../core/i18n';

// "Tools next to this site": the community overlays and how to use them alongside exile-ledger. Written 2026-12-08 from
// the tools' source (Exiled Exchange 2 0.16, Scalpel 1.0.8) and PoE Overlay II's own site (1.71.0); docs/using-overlays.md
// and docs/thirdparty-tools.md hold the background. Re-check hotkeys after the tools' 1.0 updates.

export const TOOLS_EN: ToolsHelp = {
  intro: 'Some jobs need the game window, the clipboard, your loot filter file or the trade site\'s live listings. This site '
    + 'never touches any of those, so they stay in community overlays. Use this site for what to do and when; use an overlay '
    + 'for what this exact item is listed at right now, and for editing your filter.',
  who: [
    { q: 'Buy, sell now, hold or vendor, and when in the league?', use: 'This site: Today, Decide, Find', route: '/' },
    { q: 'What is this currency worth and how fast does it trade?', use: 'This site: Find or the Loot price check', route: '/find' },
    { q: 'Is my rare worth a trade, and which modifiers matter?', use: 'This site first (tiers, verdict); then an overlay for live listings', route: '/loot' },
    { q: 'What is this exact rare or unique roll listed for right now?', use: 'Exiled Exchange 2 price check (Windows: PoE Overlay II also works)' },
    { q: 'Why did my filter show or hide this drop? Change it.', use: 'Scalpel filter editor' },
    { q: 'Highlight the items I should sell in my stash', use: 'This site: Decide → "Stash search text"', route: '/decide' },
    { q: 'Roll waystones / search stash for modifiers', use: 'Scalpel regex or Exiled Exchange 2 stash search presets' },
    { q: 'Chat shortcuts (/hideout), timers, cheat sheets', use: 'The overlays' },
  ],
  here: [
    { name: 'Modifier tiers', text: 'Paste a rare (Ctrl+C in game): every modifier gets its tier on that base, T1 = best, and the verdict counts by tier.', route: '/loot' },
    { name: 'Stack value and trade speed', text: '"Your stack of 3 ≈ …, a full stack of 10 ≈ …" and "trades ≈ N an hour, mostly against Chaos Orb: ask in Chaos".', route: '/find' },
    { name: 'Related items', text: 'On Find: what a fragment or key leads to, where an item comes from, what goes with it, each with price and verdict.', route: '/find' },
    { name: 'Unidentified uniques', text: 'Paste an unidentified unique: every unique on that base, most valuable first. Identify it if a valuable one is possible.', route: '/loot' },
    { name: 'Filter tiers (economy audit)', text: 'Loot → Highlight tiers: set each tier\'s lower bound in Div and see what lands in it before you download.', route: '/loot' },
    { name: 'Stash search text', text: 'Decide → "Stash search text": paste it into the stash search to highlight the items of the current list.', route: '/decide' },
  ],
  tools: [
    {
      key: 'ee2',
      name: 'Exiled Exchange 2',
      url: 'https://github.com/Kvan7/Exiled-Exchange-2/releases',
      platform: 'Windows and Linux (AppImage). Free, open source (MIT).',
      tagline: 'The price checker most PoE2 players use: hover an item, see the cheapest live listings.',
      useFor: 'Pricing a specific rare or unique against what is listed right now, and buying from the trade site.',
      install: [
        'Download the AppImage (Linux) or installer (Windows) from the GitHub releases page. Only that page and kvan7.github.io are official.',
        'Play PoE2 in windowed or borderless windowed mode, not exclusive fullscreen.',
        'On Linux it hooks keys through X11; under Wayland it works through XWayland. The --no-overlay flag gives a browser-only mode if the overlay misbehaves.',
      ],
      firstRun: [
        'Start Exiled Exchange 2, then the game; wait for the "attached" banner.',
        'Shift+Space → settings. Pick your league by hand at 1.0: if the saved league disappears it picks the third league in the list.',
        'Check the window title is "Path of Exile 2"; leave the core currency on Exalted.',
        'Rebind F9 if you use it for anything: by default it types /exit (back to character select).',
      ],
      features: [
        { name: 'Price check', keys: 'hold Ctrl, tap D · Ctrl+Alt+D pins it',
          text: 'Shows poe.ninja\'s price with a 7-day trend, then the cheapest live listings. On rares every modifier is a filter: untick what buyers do not pay for (flat attributes, light radius, small resistances), keep the near-max rolls, search again.' },
        { name: 'Instant buyout', text: 'Keep the listing type on "Instant buyout": those are prices you can actually buy at without whispering. A price far below the rest is usually bait.' },
        { name: '"Likely price fixed"', text: 'Many listings, almost none priced in real currency: troll prices. Ignore the cheapest few.' },
        { name: 'Currency', text: 'Exchange items show the bulk exchange quoted in Divine, Exalted and Chaos. A sanity check against this site; place the order on the in-game Currency Exchange yourself.' },
        { name: 'Item check', keys: 'unbound: set it in settings', text: 'Modifier tiers plus wiki and poe2db links for the hovered item.' },
        { name: 'Stash search presets', keys: 'a hotkey per saved string', text: 'Saved search strings (map rolling, dump-tab sorting) typed into the stash search for you.' },
        { name: 'Chat commands', keys: 'F5 /hideout · F9 /exit', text: 'More commands (@last ty, /invite @last) are there unbound.' },
        { name: 'Stash scroll', keys: 'Ctrl+mouse wheel', text: 'Switches stash tabs.' },
      ],
      tips: [
        'Selling: check the item on Find here first ("worth a player trade" or "vendor"). If it is worth it, price-check it, find the cheapest comparable instant-buyout listing, list slightly under it in your Merchant tab.',
        'Listings fail to load: Cloudflare wants a CAPTCHA. Turn on the built-in browser in settings and solve it there. Private leagues need you signed in to pathofexile.com in that browser.',
        'Settings live in ~/.config/exiled-exchange-2/apt-data/config.json (Linux).',
      ],
    },
    {
      key: 'scalpel',
      name: 'Scalpel',
      url: 'https://github.com/scalpelpoe/scalpel/releases',
      platform: 'Windows and Linux (AUR: scalpel-poe-bin; Linux is "best effort", tested on GNOME and Hyprland). Free, open source (AGPL).',
      tagline: 'Edit your loot filter in game: hover a drop, move it up or down a tier.',
      useFor: 'Seeing why your filter showed or hid a drop and changing it on the spot; re-tiering a filter by current prices.',
      install: [
        'Arch: paru -S scalpel-poe-bin (needs fuse2). Others: the AppImage or installer from the GitHub releases page.',
        'The Linux launcher forces X11 (XWayland under Wayland) and the app turns hardware acceleration off itself.',
      ],
      firstRun: [
        'Onboarding: choose PoE2.',
        'Point it at the filter folder. Under Proton: ~/.local/share/Steam/steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents/My Games/Path of Exile 2',
        'Pick the filter (see "Which loot filter" below), then hotkeys. Skip the trade login: only complex rare searches need it.',
      ],
      features: [
        { name: 'Filter editor', keys: 'Ctrl+D on a drop',
          text: 'Shows the filter block that caught the item; move the base a tier up or down, or hide it, and the filter reloads in game. Checkpoints undo a bad session of edits.' },
        { name: 'Price check', keys: 'Ctrl+A',
          text: 'poe.ninja price, live listings and, for exchange items, the exchange panel (rate, volume per hour, history). It learns which modifiers you tick and pre-ticks them.' },
        { name: 'Economy audit', keys: 'bind "openAudit", or open it from a tier block',
          text: 'Re-tiers a whole block\'s bases by current poe.ninja prices with one slider. Run it from about day 3, then weekly, on currency and unique blocks.' },
        { name: 'Online filter sync', text: 'For FilterBlade filters: keeps FilterBlade\'s updates and replays your edits on top.' },
        { name: 'Regex', keys: 'bind "openRegex"',
          text: 'Waystone, tablet, relic and vendor search strings (from poe.re). For "what to sell" lists use this site\'s Decide → Stash search text: it knows the verdicts.' },
        { name: 'Also', text: 'View in wiki / poe2db / poe.ninja hotkeys, chat macros (Ctrl+H /hideout suggested), cheat sheets with a PoE2 levelling guide.' },
      ],
      tips: [
        'Settings live in ~/.config/Scalpel/.',
        'It reads Client.txt to know the zone; on Linux it finds Steam libraries itself (SCALPEL_CLIENT_LOG overrides the path).',
      ],
    },
    {
      key: 'poeoverlay',
      name: 'PoE Overlay II',
      url: 'https://www.poeoverlay.com/download/poe-overlay-ii',
      platform: 'Windows only: neither the Overwolf nor the standalone version runs on Linux, Steam Deck or macOS. Free with ads (Premium removes them); closed source.',
      tagline: 'Popular all-in-one overlay: price estimates for rares, a market panel, campaign guide and stash valuation.',
      useFor: 'Only if you play on Windows. Its draw is a price estimate for rares (a range with a reliability rating and the modifiers that move it) from its own model trained on sales, instead of reading listings yourself. On this site\'s Linux setup, use Exiled Exchange 2 instead.',
      install: [
        'Download from poeoverlay.com: the Overwolf version, or the standalone Windows installer ("no Overwolf required", everything but Replay). Both update themselves.',
        'Works with the standalone client, Steam or Epic, on the same Windows machine as the game (not cloud gaming).',
      ],
      firstRun: [
        'Start it, then the game. If it detects the wrong game (PoE1 vs PoE2), use its game-detection help.',
        'No sign-in is needed to price check. Sign in (Google, Discord, Overwolf) only for its own features; connect your PoE account (read-only) only for private leagues.',
        'Look up the default hotkeys in its settings: its site does not list them ("Reset hotkeys to defaults" is there).',
      ],
      features: [
        { name: 'Evaluate (price check)', keys: 'the Evaluate hotkey',
          text: 'Works anywhere, in maps and on items linked in chat. Rares: an estimated price range with a reliability rating and which modifiers raise or lower it. Currency: the live Currency Exchange rate. Uniques: matched to their exact version.' },
        { name: 'Market', keys: 'Shift+Alt+click an item you own, in town or hideout',
          text: 'Opens the market panel with the item\'s modifiers filled in: live listings, saved searches, favourites and folders.' },
        { name: 'Campaign guide', text: 'Routes, optional quests and their rewards; import/export custom guides by share code.' },
        { name: 'Stash tracker', text: 'Per-item value estimates in your stash.' },
        { name: 'Service board', text: 'Player-run services (carries, crafts) posted by other players.' },
      ],
      tips: [
        'Treat its rare estimates like this site\'s priors: a range, not a sale. Check the reliability rating, and the live listings before you list.',
        'Its currency numbers come from the same official exchange data as this site; small differences are timing.',
      ],
    },
  ],
  filterTitle: 'Which loot filter: this site\'s or Scalpel\'s',
  filter: [
    'This site\'s filter is a value layer (beams on what is worth money today, by our prices) in front of NeverSink\'s filter. Scalpel edits whatever file the game uses. Regenerating ours overwrites Scalpel\'s edits, and the other way round. Pick one per phase.',
    'Campaign and the first week: this site\'s filter. Prices change daily, so regenerate daily (Loot → Install or Download). Use Scalpel\'s Ctrl+D only to see why something showed; edits last until the next regenerate.',
    'From about week 2, when prices settle: Scalpel\'s filter (NeverSink or FilterBlade with online sync), your edits, an economy audit weekly. Stop regenerating ours.',
    'Both at once, when this app runs on your gaming PC: let Scalpel edit the NeverSink file, point Ledger__BaseFilterPath at it, select this site\'s output file in game, and press Install on Loot after Scalpel edits to merge them.',
    'Loot → Highlight tiers is the economy audit for this site\'s layer: raise a tier\'s lower bound when too much beams; the preview shows what moves.',
  ],
  hotkeysTitle: 'Running more than one overlay',
  hotkeys: [
    'Exiled Exchange 2 (price check) and Scalpel (filter editor) both use Ctrl+D. Keep Scalpel on Ctrl+D and Ctrl+A, and move Exiled Exchange 2\'s price check to, for example, hold Alt + D.',
    'Or run only Exiled Exchange 2 in the campaign (pricing matters most, the filter is this site\'s) and add Scalpel when you switch to Scalpel\'s filter.',
    'Check every chat-command key: Exiled Exchange 2 sends /exit on F9 by default.',
  ],
  rules: 'These are long-standing community tools; their macros send one action per key press. Using them is your call under GGG\'s terms. This site itself only advises: it never reads the screen, presses keys or calls the trade site.',
};

export const TOOLS: ToolsHelp = dict<ToolsHelp>({ en: TOOLS_EN, ru: TOOLS_RU });
