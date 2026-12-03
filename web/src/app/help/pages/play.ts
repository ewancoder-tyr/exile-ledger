import type { PageHelp, Term } from '../help.types';
import { dict } from '../../core/i18n';
import { PLAY_PAGES_RU, PLAY_TERMS_RU } from './play.ru';

// Help for the "Play" pages: advice sized to the player's own stash, drops and plan.

export const PLAY_PAGES_EN: readonly PageHelp[] = [
  {
    key: 'today',
    route: '/',
    title: 'Today',
    group: 'play',
    personal: true,
    question: 'What should I do with my currency this session, if anything?',
    tagline: 'Open it, do the two things it says, go back to killing monsters.',
    what: 'Your session checklist. It reads your stash, your plan from Settings and how past leagues moved, and turns that into '
      + 'a short list of concrete trades (sell, convert, buy), each sized to what you actually hold, with the expected gain in Divines.',
    why: 'You do not have to read a single chart. If there is nothing worth doing it says "hold", which is the most common right '
      + 'answer. It also tells you where your wealth is safest until your next milestone.',
    cadence: 'every session, before you start playing (a minute)',
    howTo: [
      'Check the status line: league, league day, the span and your horizon. Wrong horizon? Fix it in Settings; the context bar above changes league, span and rules for every page.',
      'Check the wealth line. If it says "over 3 days old", update your Stash first: the advice is sized to it.',
      'Read "Do this session" top to bottom: the most valuable action is first.',
      'For each card, place the order yourself on the Currency Exchange; read "Skip if" before you do.',
      'Open "why" on a card to see the factors behind it if you want to know the reason.',
      'Glance at "Where to keep your wealth": if it says Divines, keep your savings in Divines.',
      '"Best per purpose" is the top of each Decide verdict (buy, sell now, store, Exalted and Chaos): the same Expected Decide shows. Use it for ideas when you have spare currency.',
    ],
    steps: [
      { target: 'today.status', title: 'Where you are in the league',
        text: 'League name, league day (or the countdown to launch), the span every number measures (now → your horizon unless the '
          + 'context bar picks another), the Div:Ex rate and your objective. Change the horizon in Settings, the span in the context bar.' },
      { target: 'today.accuracy', title: 'How far to trust it',
        text: 'The track record of predictions like these on past leagues. Open "why?" for the numbers. Read expected moves as '
          + 'direction and rough size, never as a price target.' },
      { target: 'today.wealth', title: 'Your wealth',
        text: 'Everything on your Stash page that has a price, in Divines and Exalted. Advice is sized to this, so keep the stash '
          + 'current: a warning appears when it is over 3 days old.' },
      { target: 'today.actions', title: 'Do this session',
        text: 'The checklist. Each card is one trade you place yourself: the coloured tag says sell, convert or buy, the line under '
          + 'it shows the expected gain in Divines by your horizon and the item\'s Expected move. "Skip if" says when to ignore it. Empty means hold: do nothing.' },
      { target: 'today.keep', title: 'Where to keep your wealth',
        text: 'The safest place for wealth over this span: the asset whose worst past league did best after costs. Divine, Exalted '
          + 'and Chaos show their Expected and purchasing power. Usually the answer is Divines.' },
      { target: 'today.board', title: 'Best per purpose',
        text: 'The top rows of each Decide verdict, with the same Expected, confidence and worst league Decide shows: buys ranked by '
          + 'Expected, sells by the biggest expected loss, stores by the worst league. Not sized to your stash; "all in Decide" opens the full list.' },
      { target: 'today.currency', title: 'Exalted and Chaos vs Divine',
        text: 'Their verdicts over the span. A negative Expected means they tend to lose against Divines: keep only a working reserve '
          + 'and convert the rest.' },
      { target: 'today.basis', title: 'What it is based on',
        text: 'Which past leagues the advice comes from. A handful of leagues is a small sample: priors, not forecasts.' },
    ],
    scenarios: [
      { title: 'Launch day with zero wealth',
        text: 'Before and right after 1.0 launches the page shows the launch playbook from past leagues\' first days. With an empty '
          + 'stash there is nothing to size, so read the Exalted and Chaos line and "Best per purpose" to learn what usually moves early.',
        show: [
          { target: 'today.status', title: 'Countdown and phase', text: 'Before launch you see "starts in …". Once it is live, the league day and phase "day 0–3".' },
          { target: 'today.currency', title: 'What happens to Exalted early', text: 'Early in a league Exalted usually loses value against Divines fast. If this is red, swap spare Exalted for a Divine as soon as you can afford one.' },
          { target: 'today.board', title: 'Early movers', text: 'What past leagues bought and sold in the first days, best first. Not sized to you: ideas for when you have currency to spare.' },
        ] },
      { title: 'Ten-minute session before you play',
        text: 'Update the stash if it is stale, then do the first one or two cards and play. Do not chase the rest.',
        show: [
          { target: 'today.wealth', title: 'Is the stash current?', text: 'If you see "over 3 days old", click "Update stash" first. Otherwise the card sizes are wrong.' },
          { target: 'today.actions', title: 'Do the top card', text: 'The first card is the most valuable. Read its instruction, check "Skip if", place the order on the exchange. Done.' },
        ] },
      { title: 'A stack of Exalted Orbs piling up',
        text: 'Look for a "convert" card. If there is none, the Exalted and Chaos line tells you whether Exalted is losing against Divines.',
        show: [
          { target: 'today.actions', title: 'Convert card', text: 'A "convert" card says how many Exalted to swap and at roughly what price. Your Exalted reserve from Settings is never touched.' },
          { target: 'today.currency', title: 'Exalted vs Divine', text: 'A red Expected means Exalted usually loses against Divines over the span: converting the spare is the safe move.' },
        ] },
      { title: '"Nothing to do right now — hold"',
        text: 'That is an answer, not an error. No pattern was strong enough to pay for your time. Keep your wealth in what "Where to keep your wealth" says.',
        show: ['today.actions', 'today.keep'] },
    ],
    related: [
      { route: '/stash', label: 'Stash', why: 'Advice is sized to your holdings: keep them current.' },
      { route: '/settings', label: 'Settings', why: 'Horizon, objective and reserves all come from here.' },
      { route: '/decide', label: 'Decide', why: 'Every item\'s verdict, not just the top actions.' },
      { route: '/hold', label: 'Where to hold', why: 'The full store-of-value table behind the summary.' },
    ],
  },
  {
    key: 'find',
    route: '/find',
    title: 'Find',
    group: 'play',
    question: 'I just found this. What is it worth, and what should I do with it?',
    tagline: 'One search box, one clear answer: sell, hold or keep it, who buys it, and when.',
    what: 'A single search over every currency, unique and non-unique base the site knows. Pick a suggestion, press Enter or paste '
      + 'an item copied in game (Ctrl+C), and the page answers first: sell it now, vendor it, hold it and sell at a given phase, or keep '
      + 'it as wealth; who buys it (the Currency Exchange, players or an NPC); a timeline of what it is worth if you hold it; and, for '
      + 'currency, what to convert it into. Everything else (numbers, charts, market, history, variants) is folded under "All the details".',
    why: 'You get one clear decision without going page by page: it is the Decide verdict over the context bar\'s span and rules, and '
      + 'every number is the one the other pages show. Each page is one click away in a new tab when you want more.',
    cadence: 'whenever something drops that you are unsure about',
    howTo: [
      'Click the box (or press /) and type part of a name; pick a suggestion with the arrow keys and Enter.',
      'Or hover the item in game, press Ctrl+C and paste it into the box: it searches at once and reads item level, stack size and corruption.',
      'Read the coloured answer: Sell, Vendor, Hold (and until when), Keep, or Check; "Sells to" says who will buy it.',
      'If it says Hold, the timeline shows the projected price per phase and marks where to sell.',
      'For currency, "Convert into" lists the safest places to keep the proceeds; Divine, Exalted and Chaos are always shown.',
    ],
    steps: [
      { target: 'find.search', title: 'Search anything',
        text: 'Type a name, base or group, or paste an item copied in game. Suggestions show the kind, the verdict and the price.' },
      { target: 'find.answer', title: 'What to do',
        text: 'Sell now, Vendor, Hold (sell around the named phase), Keep (a store of wealth, no need to sell) or Check by hand. '
          + 'It is the Decide verdict for the context bar\'s span; the line under it says why.' },
      { target: 'find.where', title: 'Who buys it',
        text: 'The Currency Exchange or players when the data shows demand (volume, listings); an NPC vendor when it is below your sell bar '
          + 'or nobody buys it; unclear when there are too few listings to tell.' },
      { target: 'find.timeline', title: 'Timeline',
        text: 'Today\'s price, then the price past leagues\' median move projects for each later phase, with the worst and best league. '
          + 'The framed box is where to sell. A prior from few leagues, not a forecast.' },
      { target: 'find.convert', title: 'Convert into',
        text: 'For currency: what held value most safely over your span (never lost against Divines after costs), and how many of each '
          + 'your item or stack buys. Greyed rows held value worse than what you have.' },
      { target: 'find.links', title: 'Open in a new tab',
        text: 'Every page that knows more about this item, opened on it: item charts, unique history, Decide, Where to hold and more.' },
      { target: 'find.more', title: 'All the details',
        text: 'The numbers behind the answer, the full reading, past leagues\' moves, purchasing power, price history, market, track record and variants.' },
    ],
    scenarios: [
      { title: 'A unique dropped and you have no idea what it is worth',
        text: 'Copy it in game and paste it: the answer says sell, hold or vendor, and "Sells to" says whether players will pay for it.',
        show: ['find.search', 'find.answer', 'find.where'] },
      { title: 'A stack of currency is piling up',
        text: 'Paste the stack: the page values it, says whether to hold it until a later phase, and what to convert it into when you sell.',
        show: ['find.answer', 'find.timeline', 'find.convert'] },
      { title: 'Thinking about buying something',
        text: 'Search it before you spend Divines: Hold means it rose in most past leagues; check the timeline\'s worst league before buying.',
        show: ['find.answer', 'find.timeline', 'find.links'] },
    ],
    related: [
      { route: '/decide', label: 'Decide', why: 'Every item\'s verdict side by side.' },
      { route: '/loot', label: 'Loot', why: 'Lists of what is worth selling at your level, and the loot filter.' },
    ],
  },
  {
    key: 'decide',
    route: '/decide',
    title: 'Decide',
    group: 'play',
    question: 'For any item: buy it, sell it now, hold it, keep wealth in it, or vendor it?',
    tagline: 'One yardstick for every item in the game: Mageblood vs Divine vs a stack of Exalted, side by side.',
    what: 'Every exchange item, unique and wanted base with one verdict and one headline number, Expected: the same value every '
      + 'other page shows for that item over the span. Detail columns keep the raw median, worst..best, purchasing power and history. '
      + 'A compare chart draws any of them against Divine, Exalted and Chaos.',
    why: 'Today gives you the top few actions; Decide answers "what about this one?" for anything. Use it to clear your stash: '
      + 'filter to what you hold and act on each verdict.',
    cadence: 'when you have a question about a specific item, and once every few days to clear your stash',
    howTo: [
      'Read the summary: how Divines themselves are expected to do over the span (league, span and rules come from the context bar).',
      'Click a verdict pill (Buy, Sell now, …) to see only those rows.',
      'Tick "only what I hold" to go through your own stash item by item.',
      'Search by name, base or group; pick a kind (currency, uniques, bases).',
      'Tick the box next to items to draw them in the compare chart.',
      'Compare items by Expected; read "Why" on the right before acting; hover any column header for what it means.',
      'Focus mode (context bar) hides vendor and check rows and the detail columns; "columns" picks which ones Focus shows.',
      'Change the rules in the context bar only if you want stricter or looser verdicts: they apply to every page; "Reset to defaults" undoes it.',
    ],
    steps: [
      { target: 'decide.summary', title: 'The span and the yardstick',
        text: 'The span runs from today\'s phase to your horizon unless the context bar picks another. The sell bar is the value below '
          + 'which a trade is not worth your time. The first line says how Divines themselves do: that is the bar everything else must beat.' },
      { target: 'decide.thresholds', title: 'Rules in force',
        text: 'The thresholds behind the verdicts: sell bar, leagues needed, agreement, the rise and fall that count, liquidity. They '
          + 'are one set for the whole site: change them under "Rules" in the context bar (saved to your profile when signed in).' },
      { target: 'decide.compare', title: 'Compare chart',
        text: 'Purchasing power by league day for the ticked items (default: Divine, Exalted, Chaos). Above 100 = it buys more than '
          + 'at its start. Click a name above the chart to remove it; tick rows in the table to add up to eight.' },
      { target: 'decide.verdicts', title: 'Verdict filter',
        text: 'One pill per verdict with its count. Start with "Sell now" (things to get rid of) and "Buy" (rare: only when even the '
          + 'worst past league beat Divines after costs). The line beside the pills says how that verdict is ranked.' },
      { target: 'decide.controls', title: 'Search and filters',
        text: 'Search names, bases or groups. "Kind" narrows to currency, uniques or non-unique bases. "only what I hold" shows only '
          + 'items on your Stash page.' },
      { target: 'decide.table', title: 'The table',
        text: 'One row per item: price, verdict, Expected (the headline), confidence, worst league, then detail (purchasing power, the '
          + 'raw median with worst..best, leagues, volume), when to sell, what you hold and why. Click headers to sort; "columns" picks '
          + 'what Focus mode shows. Highlighted rows are ones you hold.' },
      { target: 'decide.rules', title: 'Rares and other non-unique drops',
        text: 'No source prices rares or bases in PoE2, so these are community rules of thumb. Check the trade site by hand before '
          + 'listing anything they flag.' },
    ],
    scenarios: [
      { title: 'Clearing your stash after a long session',
        text: 'Go through what you hold: sell what falls, keep what rises, vendor what is below the bar.',
        show: [
          { target: 'decide.controls', title: 'Tick "only what I hold"', text: 'Shows only the items on your Stash page. Keep it current on the Stash page.' },
          { target: 'decide.verdicts', title: 'Start with "Sell now"', text: 'These usually fall by your horizon. Sell them on the exchange, or list uniques in your Merchant tab.' },
          { target: 'decide.table', title: 'Read "Sell around" for holds', text: 'For "Hold, sell later" rows, the "Sell around" column tells you which phase to sell in. Note it and move on.' },
        ] },
      { title: '"Is my Mageblood losing value faster than my Divines?"',
        text: 'Search for the item, tick it, and read the compare chart and the purchasing-power column.',
        show: [
          { target: 'decide.controls', title: 'Search it', text: 'Type the name. Uniques show their base type beside the name.' },
          { target: 'decide.table', title: 'Tick it and read "Expected"', text: 'Positive = holding it beat holding Divines after costs; "Purchasing power" adds the Divine\'s own change. Tick the box to draw it.' },
          { target: 'decide.compare', title: 'Compare the lines', text: 'The thick gold line is Divine. If your item\'s line sits below it by your horizon, Divines are the better store.' },
        ] },
      { title: 'A drop worth almost nothing',
        text: 'Anything below the sell bar with no clear rise ahead is "Vendor": not worth a trade. Raise the bar if your time is worth more.',
        show: [
          { target: 'decide.summary', title: 'The sell bar', text: 'Below this value (in Ex) a trade is not worth your time. One value for the whole site.' },
          { target: 'decide.thresholds', title: 'Move the bar', text: 'Open "Rules" in the context bar and drag "Sell bar" up to vendor more; 0 switches it off. Every page follows.' },
        ] },
    ],
    related: [
      { route: '/', label: 'Today', why: 'The top actions, sized to your stash.' },
      { route: '/stash', label: 'Stash', why: '"only what I hold" reads it.' },
      { route: '/uniques', label: 'Uniques', why: 'Price history for a unique.' },
      { route: '/track-record', label: 'Track record', why: 'How often priors like these were right.' },
    ],
  },
  {
    key: 'loot',
    route: '/loot',
    title: 'Loot',
    group: 'play',
    personal: true,
    question: 'I just found this: sell it, keep it or vendor it?',
    tagline: 'Ctrl+C in game, Ctrl+V here, know in a second. Plus a loot filter that lights up what is worth money.',
    what: 'A price check for any item copied in game, lists of the uniques and currency worth selling at your level, and a '
      + 'generated loot filter that highlights valuable drops on top of NeverSink\'s filter.',
    why: 'You do not have to learn prices. Paste an item and get a verdict; install the filter and the game itself tells you '
      + 'what to pick up. Lists are cut to drops you can actually find at your level.',
    cadence: 'whenever a drop puzzles you; regenerate the filter daily and when you level up',
    howTo: [
      'Set your character level (and "save as my level") so lists show only what can drop for you.',
      'Hover an item in game, press Ctrl+C, paste it into Price check: it checks on paste.',
      'Uniques worth selling: list them in your Merchant tab at about the shown value.',
      'Currency "Sell" list: trade those on the Currency Exchange; "Keep" list: hold them, they usually rise.',
      'Use the search box to filter every list at once.',
      'Download or install the loot filter; select it in Options → Game. Regenerate it daily.',
    ],
    steps: [
      { target: 'loot.level', title: 'Your character level',
        text: 'Lists show only what can drop up to your area level (your level + 10). Empty shows everything, endgame drops included. '
          + '"save as my level" stores it in Settings for the filter and other pages.' },
      { target: 'loot.header', title: 'Price basis',
        text: 'Which league the prices come from, how fresh the unique prices are, the Div:Ex rate and the value from which a drop is '
          + 'worth selling (your loot threshold).' },
      { target: 'loot.pc', title: 'Price check',
        text: 'Paste an item copied in game (Ctrl+C). The verdict comes in colour: green sell to players, blue keep, grey vendor. '
          + '"suspect data" means too few listings: check the trade site before pricing it.' },
      { target: 'loot.search', title: 'Search',
        text: 'Filters every list on the page at once: by name, base type or group.' },
      { target: 'loot.uniques', title: 'Uniques worth selling',
        text: 'Uniques that can drop for you and are worth more than your threshold. Value is the asking price; "Listed" is how many '
          + 'copies are for sale: few listings, shaky price.' },
      { target: 'loot.currency', title: 'Currency and exchange items',
        text: 'Sell: worth trading on the exchange now. Keep: usually rises by your horizon, so hold on to it. The "Past leagues" '
          + 'column shows the usual move.' },
      { target: 'loot.others', title: 'Suspect, cheap and vendor items',
        text: 'Everything else: prices too thin to trust, cheap currency worth keeping for crafting or bulk sales, and items only worth gold.' },
      { target: 'loot.filter', title: 'Loot filter',
        text: 'Generates a filter that adds value highlights in front of NeverSink\'s. Pick strictness (auto follows your level) and '
          + 'the highlight threshold, then download or install it. Regenerate daily: prices move.' },
    ],
    scenarios: [
      { title: 'A unique dropped mid-campaign',
        text: 'Copy it in game and paste it. If it says sell, list it in your Merchant tab slightly under the shown value.',
        show: [
          { target: 'loot.pc', title: 'Paste it here', text: 'Hover the item in game, Ctrl+C, then Ctrl+V here. It checks on paste. Several variants? "Other variants" lists them.' },
          { target: 'loot.uniques', title: 'Compare to what else is worth selling', text: 'Values are asking prices: list a little under to sell quickly.' },
        ] },
      { title: 'Set and forget: the loot filter',
        text: 'Install the filter once and regenerate it daily: the game then highlights drops worth selling, so you need this page less.',
        show: [
          { target: 'loot.level', title: 'Save your level', text: 'Auto strictness follows it: regular in the campaign, semi-strict from 65, strict from 80.' },
          { target: 'loot.filter', title: 'Download or install', text: '"Install to game folder" writes it directly; otherwise put the file in Documents/My Games/Path of Exile 2 and select it in Options → Game.' },
        ] },
      { title: 'Currency piling up in the stash',
        text: 'Check which exchange items to sell now and which to keep for later.',
        show: [
          { target: 'loot.currency', title: 'Sell vs Keep', text: 'Sell the top list on the exchange; keep the bottom list, it usually rises by your horizon.' },
          { target: 'loot.others', title: 'Cheap currency', text: 'Cheap currency is never vendor trash: keep it for crafting or sell it in bulk.' },
        ] },
    ],
    related: [
      { route: '/uniques', label: 'Uniques', why: 'Price history and detail for any unique.' },
      { route: '/decide', label: 'Decide', why: 'One verdict per item, against your horizon.' },
      { route: '/settings', label: 'Settings', why: 'Level and loot threshold live here.' },
    ],
  },
  {
    key: 'stash',
    route: '/stash',
    title: 'Stash',
    group: 'play',
    personal: true,
    question: 'What do I hold, and what is it worth?',
    tagline: 'Paste your stash, or let an AI read your screenshots: two minutes, and every page knows what you own.',
    what: 'Your holdings, entered by hand (the game has no stash API and this site never reads the game): a pasted list, an item '
      + 'copied in game, an AI reading your screenshots, or one item at a time. Each row shows its price, value and verdict.',
    why: 'Today sizes every action to these numbers and Decide can filter to what you hold. Stale holdings mean wrong advice.',
    cadence: 'every few days, or after a big trade',
    howTo: [
      'Paste a list like "divine 12, exalted 340" into Paste and press Read.',
      'Check the recognised items; fix anything under "Not recognised".',
      'Press "Replace all" for a full stocktake, or "Add / update these" for a few changes.',
      'Or: screenshot your stash tabs, send them to an AI with the prompt provided, paste its answer.',
      'Edit a quantity directly in the table; "remove" deletes a row.',
      'Read the Verdict column, or open Decide with only what you hold.',
    ],
    steps: [
      { target: 'stash.totals', title: 'Total wealth',
        text: 'Value of everything with a current price, in Divines and Exalted. "oldest entry" shows when you last updated the stalest row.' },
      { target: 'stash.holdings', title: 'Holdings',
        text: 'One row per item: quantity (editable), price and value in Divines, and the Decide verdict for it. Items without a price '
          + 'show — and are left out of the total.' },
      { target: 'stash.verdicts', title: 'Verdicts for everything you hold',
        text: 'Opens Decide filtered to your holdings: sell now, hold, store or vendor, with the reason for each.' },
      { target: 'stash.paste', title: 'Paste',
        text: 'One item per line or comma-separated, abbreviations allowed. Press Read to preview what was recognised, then Replace all '
          + '(full stocktake) or Add / update these (keep the rest).' },
      { target: 'stash.ai', title: 'Let an AI read your screenshots',
        text: 'Copy the prompt, send it with screenshots of your stash tabs to any AI that reads images, paste its answer above and press Read. '
          + 'Lines it is unsure of show as not recognised so you can check them.' },
      { target: 'stash.add', title: 'Add one item',
        text: 'Search by name, pick it, enter the quantity, Add. Adding an item you already hold sets its quantity to the new value.' },
    ],
    scenarios: [
      { title: 'First time: a full stocktake',
        text: 'Screenshot your currency tab and other stash tabs and let an AI write the list, then Replace all.',
        show: [
          { target: 'stash.ai', title: 'Copy the prompt', text: 'Open this, press Copy, and send the prompt with your screenshots to an AI that can read images.' },
          { target: 'stash.paste', title: 'Paste its answer', text: 'Paste the answer, press Read, check "Not recognised", then press Replace all.' },
          { target: 'stash.totals', title: 'Check the total', text: 'Does the wealth look right? If something is missing, add it below.' },
        ] },
      { title: 'After a trade',
        text: 'Change just the rows that moved: edit the quantity in the table, or add the new item.',
        show: [
          { target: 'stash.holdings', title: 'Edit the quantity', text: 'Type the new number in the Qty box; it saves when you leave the box. 0 removes it.' },
          { target: 'stash.add', title: 'Add what you bought', text: 'Search, pick, quantity, Add.' },
        ] },
      { title: 'What should I get rid of?',
        text: 'Read the Verdict column, then open Decide with only what you hold for the reasons.',
        show: ['stash.holdings', 'stash.verdicts'] },
    ],
    related: [
      { route: '/', label: 'Today', why: 'Advice sized to these holdings.' },
      { route: '/decide', label: 'Decide', why: 'Verdict and reason for each holding.' },
      { route: '/loot', label: 'Loot', why: 'Price-check gear and uniques, which do not go here.' },
    ],
  },
];

export const PLAY_TERMS_EN: Record<string, Term> = {
  assetKind: { term: 'Kind (currency · unique · base)', what: 'currency: anything traded on the Currency Exchange; unique: unique items priced from listings; base: non-unique bases crafters want, judged by rules of thumb.' },
  ruleConfidence: { term: 'Rule confidence', what: 'How much the community source behind a rule of thumb can be trusted. Click it for the source.' },
  dropSource: { term: 'Drops', what: 'Where the item drops, when it only drops in particular content.' },
  oldestEntry: { term: 'Oldest entry', what: 'When the least recently updated holding was last changed.',
    use: 'Older than a few days: update your stash so the advice is sized right.' },
  basis: { term: 'Basis', what: 'Which past leagues and which rule the advice is built from.' },
  lootVerdict: { term: 'Loot verdict', what: 'sell: worth selling to players; keep: usually rises by your horizon; low: cheap, keep for crafting or sell in bulk, never vendor; vendor: only worth gold.' },
  pastLeaguesCol: { term: 'Past leagues', what: 'Median change of this item over the same stretch of past leagues (asking prices from poe2scout for uniques), with n = leagues.',
    use: 'Positive: it usually rose from here, so selling later may pay. Negative: sell soon.' },
  areaLevel: { term: 'Area level filter', what: 'Only items that can drop up to your level + 10 are listed. Endgame-only exchange items are hidden until you get there.' },
  phaseLabel: { term: 'League phase', what: 'The stretch of league age you are in now, such as "day 3–7". Prices follow the same lifecycle every league.' },
};

export const PLAY_PAGES = dict<readonly PageHelp[]>({ en: PLAY_PAGES_EN, ru: PLAY_PAGES_RU });
export const PLAY_TERMS = dict<Record<string, Term>>({ en: PLAY_TERMS_EN, ru: PLAY_TERMS_RU });
