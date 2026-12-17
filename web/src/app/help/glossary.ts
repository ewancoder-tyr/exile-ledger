import type { Term } from './help.types';
import { PAGE_TERMS } from './registry';
import { dict } from '../core/i18n';
import { GLOSSARY_RU } from './glossary.ru';

/**
 * Every abbreviated or obscure term on the site. Elements marked `appTerm="key"` show the entry on hover and focus;
 * the Help page lists all of them. Keep `what` to what it is and `use` to what a reader does with it.
 * The Russian entries are in glossary.ru.ts, same keys.
 */
export const GLOSSARY_EN = {
  // ---- currencies and units ----
  unit: { term: 'Count in (Div / Ex)', what: 'The currency the site shows prices in and measures moves and verdicts against. The switch is in the context bar.',
    use: 'Ex suits the campaign, before you own a Divine. Exalts usually lose value as a league ages, so more items read "hold" in Ex. Every page follows it, Track record and Long term included, and so does Telegram (/unit ex there).' },
  div: { term: 'Div (Divine Orb)', what: 'The main store currency, and the site\'s yardstick unless you count in Ex.',
    use: '0% "in Div" means "as good as holding Divines". Positive beats holding Divines, negative loses to it.' },
  ex: { term: 'Ex (Exalted Orb)', what: 'The everyday currency: cheap items are priced in Exalted Orbs.',
    use: 'Keep a working reserve of Ex for small trades; convert spare Ex to Divines when Ex is falling against Div.' },
  chaos: { term: 'Chaos (Chaos Orb)', what: 'The third anchor currency, used for mid-priced trades and crafting.' },
  anchor: { term: 'Anchor (Divine, Exalted, Chaos)', what: 'The three currencies pinned on top of every holding view.',
    use: 'Compare any idea against simply holding {Us}: if it does not beat that, keep {Us}.' },
  divEx: { term: 'Div:Ex', what: 'How many Exalted Orbs one Divine Orb buys.',
    use: 'Rising Div:Ex means Ex is losing value: convert spare Ex into Divines. Falling means the opposite.' },
  chaosDiv: { term: 'Chaos:Div', what: 'How many Chaos Orbs one Divine Orb buys.' },
  pricedInEx: { term: 'Priced in Ex', what: 'Cheap items whose market is quoted in Exalted rather than Divines; their moves are shown in Ex.' },

  // ---- market data ----
  cx: { term: 'CX (Currency Exchange)', what: 'The official in-game Currency Exchange. Its hourly history is this site\'s ground truth for every exchange item.',
    use: 'CX data is at least an hour old and has no order book: good for timing and conversion, not for flipping.' },
  vwap: { term: 'VWAP', what: 'Volume-weighted average price: the average price of everything that traded in an hour, weighted by quantity.',
    use: 'The fairest single "price" for an hour. Place orders near it, not at the best or worst fill.' },
  quote: { term: 'Quote currency', what: 'The currency a price is expressed in. An item can trade against several (Div, Ex, Chaos…).' },
  executedBand: { term: 'Executed lo–hi', what: 'The lowest and highest price that actually traded in that hour.',
    use: 'A wide band means a jumpy market: place limit orders, not market-price ones.' },
  vol24h: { term: 'Vol 24h', what: 'Value traded over the last 24 hours, in {Us} (or in items where the column says so).',
    use: 'Liquidity. Low volume means you may wait a long time to fill, and the price is easier to push around.' },
  hoursTraded: { term: 'Hours traded', what: 'How many of the last 24 hours had at least one trade.',
    use: 'Below about 6/24 the market is thin: expect slow fills and noisy prices.' },
  stock: { term: 'Stock', what: 'Units listed for sale on the exchange right now.',
    use: 'Rising stock with a falling price is supply arriving: avoid buying into it.' },
  stockChg: { term: 'Stock 24h', what: 'Change in listed stock over the last 24 hours.' },
  chg: { term: '1h · 24h · 7d', what: 'Price change over the last hour, day and week, in {Us}.',
    use: 'Momentum only. Big 24h moves on thin volume often reverse.' },
  zScore: { term: 'z (robust z-score)', what: 'How far the price is from its own recent median, in typical-deviation units. 0 = normal.',
    use: 'Below −2: unusually cheap for itself; above +2: unusually expensive. Check volume before acting.' },
  rsi: { term: 'RSI (14)', what: 'Relative Strength Index over 14 hourly prices, 0–100.',
    use: 'Above 70: recent rise was steep (overbought); below 30: steep fall (oversold). A hint, not a signal.' },
  dropLevel: { term: 'Drop lvl', what: 'The item level from which the item can drop.',
    use: 'Above your area level it cannot drop for you yet.' },
  levelReq: { term: 'Lvl req', what: 'Character level needed to equip the item.' },
  listings: { term: 'Listed', what: 'How many copies poe.ninja saw listed for sale.',
    use: 'Few listings (under about 10) mean the price is a guess: check the trade site.' },
  askingPrice: { term: 'Asking price', what: 'What sellers ask for, from listings (poe.ninja, poe2scout). Not what buyers actually paid.',
    use: 'Expect to sell a little under it. Unique prices are always asking prices.' },
  spark: { term: '7d chart (sparkline)', what: 'Tiny price line over the last 7 days.' },
  suspect: { term: 'Suspect data', what: 'Prices with too few listings or trades, or an outlier, flagged as untrustworthy.',
    use: 'Never trade on a suspect price without checking the trade site by hand.' },
  newestHour: { term: 'Newest hour', what: 'The newest hour of exchange history stored. CX history is published with a delay, so 1–2 hours behind is normal.' },
  backfill: { term: 'Backfill', what: 'Downloading every past hour of exchange history. Until it finishes, older charts and priors are incomplete.' },
  caveat: { term: 'patch tag', what: 'A game patch changed this item (drop rate, recipe, use), so past leagues may not apply.',
    use: 'Hover the tag for the note; trust its history less.' },
  thin: { term: 'thin', what: 'Too little volume to move real wealth in and out without moving the price.' },
  movers: { term: 'Movers', what: 'Biggest gainers, losers and volume leaders over the chosen window, among markets with enough volume.',
    use: 'Descriptive: what is moving, not what to buy. Open the item before acting.' },
  activity: { term: 'Activity', what: 'Value traded per hour across the whole exchange, and how many markets were active.' },

  // ---- league time ----
  leagueDay: { term: 'League day', what: 'Days since the league launched. Every lifecycle comparison lines up leagues by this.' },
  phase: { term: 'Phase', what: 'A stretch of league age: day 0–3, 3–7, 7–14, 14–30, 30–60, 60–120 and 120+.',
    use: 'Prices follow a lifecycle; comparing the same phase across leagues is how every prior is made.' },
  horizon: { term: 'Horizon', what: 'How far ahead advice looks: your next milestone, your stop day or the league end, whichever comes first (Settings).',
    use: 'Set milestones and a stop day so advice never suggests holding past the time you stop playing.' },
  milestone: { term: 'Milestone', what: 'A point in your play by league day, e.g. "Campaign done" by day 10 (Settings).' },
  stopDay: { term: 'Stop day', what: 'League day you expect to stop playing. Nothing is suggested to hold past it.' },
  launchPlaybook: { term: 'At league launch', what: 'What past leagues did in their first days: the playbook for a fresh league such as 1.0.' },
  permanent: { term: 'Permanent league (Standard)', what: 'The league characters and items move to when a challenge league ends. Its economy never resets.' },
  segment: { term: 'permanent / all', what: 'permanent = Standard\'s history since the first challenge league; all = including early access, when Standard was itself the fresh economy.' },
  leagueEvent: { term: 'League start / end effect', what: 'What an item did in Standard around the start or end of a challenge league.',
    use: 'Items that rise when a league ends are worth holding into the end of the league if you move to Standard.' },

  // ---- priors and statistics ----
  prior: { term: 'Prior', what: 'What the item did over the same stretch of past leagues. A starting expectation, not a forecast.',
    use: 'Read it as direction and rough size. 1.0 is free-to-play with a new player base; history may not repeat.' },
  median: { term: 'Median', what: 'The middle outcome across past leagues: half did better, half worse.' },
  range: { term: 'Range (worst..best)', what: 'The worst and the best past league for this move.',
    use: 'If even the worst is positive, the pattern is consistent. A range spanning zero is a coin toss.' },
  agree: { term: 'Agree (k/n)', what: 'Past leagues whose move had the same sign as the median, out of those with data.',
    use: '3/3 or 4/5 is consistent; 2/4 is no pattern. Few leagues = little evidence.' },
  leagues: { term: 'Leagues (n)', what: 'Number of past leagues behind a number.',
    use: 'Fewer than 3 is too little to act on; most verdicts require 3.' },
  n: { term: 'n', what: 'Sample size: past leagues (or events) behind the number next to it.' },
  excluded: { term: '! (leagues left out)', what: 'Some past leagues were dropped from this number because their data was suspect.' },
  index: { term: 'Index (×, 100)', what: 'Price divided by a reference (the league\'s start price, or the item\'s own median), so leagues with different price levels can be compared.',
    use: '×2 or 200 = double the reference; ×0.5 or 50 = half.' },
  peak: { term: 'Peak / trough phase', what: 'The phase where the median path is highest (▲) or lowest (▼).',
    use: 'Sell holdings near their peak phase, buy near the trough.' },
  heatmap: { term: 'Lifecycle heatmap', what: 'Each cell is the item\'s median price in that phase, as an index where 100 = its own league median. Green above, red below; the outlined cell is the peak.' },
  band80: { term: '80% band', what: '80% of past outcomes landed within this range of the predicted price (actual ÷ predicted − 1).',
    use: 'A ±40% band means a "+20%" call could easily end anywhere between −20% and +60%. Use it to size, not to target.' },
  directionRight: { term: 'Direction right', what: 'Share of past predictions whose direction (up or down against {Us}) turned out right.',
    use: 'Above about 65% the direction is worth acting on; near 50% it is a coin toss.' },
  confidentRight: { term: 'Confident right', what: 'The same rate, for only the confident predictions (most leagues agreeing): the ones the advice acts on.' },
  coverage: { term: 'In past range', what: 'Share of actual outcomes that landed inside the past leagues\' own worst..best range.' },
  loo: { term: 'loo (leave one out)', what: 'Backtest mode: each past league is predicted from all the other past leagues.',
    use: 'Most data, and the closest match to how 1.0 is predicted.' },
  forward: { term: 'forward', what: 'Backtest mode: each league is predicted only from leagues that started before it. What we would really have known; fewer leagues.' },
  trackRecord: { term: 'Track record', what: 'How often this kind of prediction was right when checked on past leagues with today\'s rules.',
    use: 'Click it for the full backtest. "few checks" means the rate itself is shaky.' },
  unvalidated: { term: 'unvalidated', what: 'No backtest measures this number yet. Treat it as a hypothesis.' },
  fewChecks: { term: 'few checks', what: 'Few leagues or few predictions were checked: the rate can move a lot with one more league.' },
  margin: { term: 'margin', what: '80% of past outcomes landed within this range of the expected price.' },
  factors: { term: 'Factors', what: 'The parts of a pick\'s score: lifecycle prior, 7-day trend and how stretched the price is from its 7-day median. Positive helps, negative hurts.' },
  nEff: { term: 'nEff', what: 'Effective independent samples. Overlapping windows are not independent; nEff = history ÷ horizon is the honest sample size.',
    use: 'Below about 5, the number is anecdote, not evidence.' },
  p10: { term: 'p10', what: 'Bad case: 10% of holding windows did worse than this.' },
  p90: { term: 'p90', what: 'Good case: 10% of holding windows did better than this.' },
  hit: { term: 'Kept value / Hit', what: 'Share of holding windows in which the item kept or gained value in that currency.' },
  cagr: { term: 'CAGR', what: 'Compound annual growth rate: the yearly return that would produce the whole-history change.' },
  annVol: { term: 'Ann. vol', what: 'Annualised volatility: how much the price swings. Higher = riskier store of value.' },
  maxDrawdown: { term: 'Max DD', what: 'Maximum drawdown: the worst fall from a high to a later low over the history.',
    use: 'How much you would have lost at worst by holding it.' },
  windows: { term: 'Windows', what: 'How many start days the holding return was measured from (they overlap heavily: see nEff).' },

  // ---- holding and verdicts ----
  expected: { term: 'Expected', what: 'The one headline number for an item, the same on every page: past leagues\' median move against holding {Us} over the span, pulled towards 0 when few leagues stand behind it or they disagree, after the round-trip cost of switching in and out of {Us}.',
    use: 'Compare anything with anything by it. Every "best" list ranks by it, except "where to keep wealth", which ranks by the worst league. Raw medians and ranges are in the detail columns.' },
  confidence: { term: 'Confidence', what: 'How much history stands behind a number. high: 4+ past leagues and 80%+ moved the same way; medium: 3+ and 60%+; low: less.',
    use: 'Low-confidence rows are hidden in Focus mode (fewer leagues than the rules need).' },
  worstNet: { term: 'Worst league (after costs)', what: 'How holding it did in its worst past league over the span, after the round-trip cost.',
    use: 'Above 0: it beat holding {Us} even in its worst league. "Where to keep wealth" ranks by this: safety first.' },
  focusMode: { term: 'Focus / Full data', what: 'Full data shows every column and every row. Focus shows the columns you picked per table (detail columns start hidden) and hides rows below the rules (too few leagues, too thin a market, no trade to make).',
    use: 'Switch in the context bar. A line over each table says how many rows Focus hid, with a button back to everything.' },
  purchasingPower: { term: 'Purchasing power', what: 'What holding an item does to what you can buy: its move in {Us} combined with the {U1}\'s own change against a volume-weighted basket of everything traded.',
    use: 'One measure for every asset, the Divine included. Higher is better; negative means you lose buying power by holding it.' },
  basket: { term: 'Basket', what: 'A volume-weighted bundle of the most traded items, used as "everything else" when measuring purchasing power.' },
  afterCosts: { term: 'After costs', what: 'The move in {Us} after the round-trip switching cost: buying now and selling back to {Us} later.',
    use: 'If it is not positive after costs, switching is not worth it.' },
  switchCost: { term: 'Switching cost', what: 'What you lose to the spread buying an item now and selling it back later, as a share of the value.' },
  beatDiv: { term: 'Beat {U}', what: 'Past leagues in which holding the item beat holding {Us} over this span.' },
  movedSoFar: { term: 'now ±x%', what: 'How far the item already is from its typical price for this phase in the live league.',
    use: 'If it already rose, less of the usual move is left. The numbers show only what is left.' },
  best: { term: 'best', what: 'Where history says to keep wealth over this span: {Us}, unless something beat them in every past league even after costs.' },
  verdict: { term: 'Verdict', what: 'One call per item: Buy, Sell now, Hold and sell later, Store of value, Sell (when convenient), Check by hand or Vendor.' },
  vBuy: { term: 'Buy', what: 'Rose against {Us} in past leagues by your horizon, even in the worst league, after costs, and the market is liquid.' },
  vSellNow: { term: 'Sell now', what: 'Usually falls by your horizon: sell before it does.' },
  vSellLater: { term: 'Hold, sell later', what: 'Usually rises first: keep it and sell around the phase in "Sell around".' },
  vStore: { term: 'Store of value', what: 'Where wealth should sit between trades: the asset that loses the least purchasing power.' },
  vSell: { term: 'Sell (when convenient)', what: 'Worth selling, no strong timing pattern either way.' },
  vCheck: { term: 'Check by hand', what: 'No trustworthy price (too few listings, or a rare judged by its mods): check the trade site before acting.' },
  vVendor: { term: 'Vendor', what: 'Worth less than your sell bar and no clear rise ahead: sell it to an NPC, it is not worth a trade.' },
  sellBar: { term: 'Sell bar', what: 'The value (in Ex) below which an item is not worth trading: Decide\'s vendor line, Loot\'s lists and the loot filter\'s highlight. One value, in the context bar\'s rules and in Settings.',
    use: 'Raise it when your time is worth more; 0 switches the bar off.' },
  holdMove: { term: 'Rise to hold for', what: 'The median rise in {Us} (after the cost of selling later) that makes something a buy or a hold.' },
  fallMove: { term: 'Fall to sell ahead of', what: 'The median fall in {Us} that makes something "sell now".' },
  minAgree: { term: 'Leagues agreeing', what: 'Share of past leagues that must move the same way as the median before a verdict is made.' },
  minLeagues: { term: 'Past leagues needed', what: 'How much history a verdict needs. Fewer = more verdicts, less certainty.' },
  sellAround: { term: 'Sell around', what: 'For buys and holds: the league phase in which the item usually peaks.' },
  youHold: { term: 'You hold', what: 'Quantity from your Stash page and its value in {Us}.' },
  compare: { term: 'Compare chart', what: 'Purchasing power by league age for the ticked items, 100 at their first phase with a price. Divine is the thick gold line.' },

  // ---- personal ----
  objective: { term: 'Objective', what: 'accumulate: grow wealth in {Us}; preserve: only protective conversions and sells; burn: spend freely, no trading advice.' },
  burn: { term: 'Burn mode', what: 'You are spending freely on your character: the site shows no buy, sell or convert suggestions.' },
  exReserve: { term: 'Exalted reserve', what: 'Exalted Orbs kept for small trades and crafting; never suggested for conversion.' },
  lootThreshold: { term: 'Loot threshold', what: 'A drop is worth selling to players when it is worth at least this many Exalted Orbs. Drives Loot, the loot filter and the sell bar.' },
  actionsPerSession: { term: 'Actions per session', what: 'The most trades Today asks for at once.' },
  wealth: { term: 'Wealth', what: 'Value of everything on your Stash page that has a current price, in {Us}.' },
  expectedGain: { term: 'Expected gain', what: 'What following the action adds to your wealth by the horizon, in {Us}, if the item moves like the past-league median.',
    use: 'A rough size, not a promise: see the track record band.' },
  skipIf: { term: 'Skip if', what: 'When to ignore the action, e.g. if the price has already moved.' },
  watchList: { term: 'Watch list', what: 'Patterns worth knowing that are not sized to your stash: items you do not hold but might buy or sell.' },
  actionKind: { term: 'sell · convert · buy', what: 'sell: turn an item into {Us} before it falls. convert: swap spare Ex (or another currency) into Divines or a better store. buy: spend {Us} on something that usually rises by your horizon.' },
  priceLeague: { term: 'Price league', what: 'The league unique prices come from. Before 1.0 launches it is the last league with prices.' },
  merchantTab: { term: 'Merchant tab', what: 'The in-game tab for listing items for sale to other players.' },

  // ---- loot filter ----
  strictness: { term: 'Strictness', what: 'How much NeverSink\'s filter hides. Auto follows your level: regular in the campaign, semi-strict from 65, strict from 80.' },
  highlightFrom: { term: 'Highlight from (Ex)', what: 'Items worth at least this many Exalted get a value highlight in the generated filter.' },
  neverSink: { term: 'NeverSink', what: 'The most used PoE2 loot filter. The generated filter adds value highlights in front of it and never hides anything.' },

  // ---- data sources ----
  poeNinja: { term: 'poe.ninja', what: 'Community price site. Source of the live unique prices (asking prices) and their 7-day change.' },
  poe2scout: { term: 'poe2scout', what: 'Community price history site. Source of day-by-day unique prices and past-league unique priors (asking prices, supplementary).' },
  poedb: { term: 'poedb link', what: 'Opens the item on poedb.tw: its stats, drop sources and mods.' },
} satisfies Record<string, Term>;

export type TermKey = keyof typeof GLOSSARY_EN;

/** The glossary in the page's language. */
export const GLOSSARY: Readonly<Record<TermKey, Term>> = dict<Readonly<Record<TermKey, Term>>>({ en: GLOSSARY_EN, ru: GLOSSARY_RU });

export function term(key: string): Term | null {
  return (GLOSSARY as Record<string, Term>)[key] ?? PAGE_TERMS[key] ?? null;
}

/** All entries, alphabetical by term, for the Help page. */
export function glossaryList(): { key: string; t: Term }[] {
  return Object.entries({ ...PAGE_TERMS, ...(GLOSSARY as Record<string, Term>) })
    .map(([key, t]) => ({ key, t }))
    .sort((a, b) => a.t.term.localeCompare(b.t.term));
}
