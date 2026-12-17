import type { PageHelp, Term } from '../help.types';
import { dict } from '../../core/i18n';
import { SETUP_PAGES_RU, SETUP_TERMS_RU } from './setup.ru';

export const SETUP_PAGES_EN: readonly PageHelp[] = [
  {
    key: 'settings',
    route: '/settings',
    title: 'Settings',
    group: 'setup',
    personal: true,
    question: 'What should every advice screen know about you: league, plan, goal and level?',
    tagline: 'Two minutes of setup, and every number on the site is sized to your plan.',
    what: 'Your profile: which league advice follows, when 1.0 starts, the milestones of your play, the day you stop, what you want '
      + '(accumulate, preserve or burn), your character level, how many trades you want per session, the Exalted you keep for '
      + 'crafting and the value below which a drop is not worth selling. Below it: Telegram, notifications and your signed-in browsers.',
    why: 'Today, Decide, Loot and the loot filter all read this page. The horizon (how far ahead advice looks) comes from your '
      + 'milestones and stop day, so advice never asks you to hold something past the time you stop playing. Wrong settings mean '
      + 'advice for someone else\'s game.',
    cadence: 'once before launch, then whenever your plan changes (campaign done, endgame reached, a break ahead)',
    howTo: [
      'Leave League on "automatic": it follows the newest softcore challenge league, or your planned league once it appears.',
      'Set the planned start to the 1.0 launch, so the advice runs the launch playbook and counts down to it.',
      'Add milestones in league days, e.g. "Campaign done" at day 10, "Maps" at day 21.',
      'Set a stop day if you know when you will stop; leave it empty otherwise.',
      'Pick an objective: accumulate to grow wealth, preserve to only protect it, burn to switch trading advice off.',
      'Fill in your character level, Exalted reserve and sell bar; adjust the Rules only if verdicts feel too loose or strict; then press Save.',
      'Link Telegram or turn on notifications if you want alerts without opening the site.',
    ],
    steps: [
      { target: 'settings.league', title: 'Which league', text: 'Your default league: the context bar\'s "Auto" follows it on every page. Automatic follows the newest softcore challenge league, or the planned league below once its data appears. Pick one only to pin the advice to it, e.g. hardcore.' },
      { target: 'settings.start', title: 'Planned start', text: 'When the next league launches, in Tbilisi time. Before it, Today shows a countdown and the launch playbook: what past leagues did in their first days.' },
      { target: 'settings.milestones', title: 'Milestones', text: 'Points in your play, in league days. Advice looks ahead to the next milestone: "sell before you reach maps" rather than "sell before the league ends".' },
      { target: 'settings.stop', title: 'Stop day', text: 'The league day you expect to stop. Nothing is suggested to hold past it. Empty means no end.' },
      { target: 'settings.objective', title: 'Objective', text: 'accumulate: buy what tends to rise, sell what tends to fall. preserve: only sells and conversions that protect value. burn: no trading advice at all, for when you are spending everything on your character.' },
      { target: 'settings.level', title: 'Character level', text: 'Loot advice and the loot filter show only what can drop at your level + 10. Update it as you level; empty shows everything.' },
      { target: 'settings.actions', title: 'Actions per session', text: 'The most trades Today asks for at once. Keep it low (2–3) if you trade between maps and do not want a chore list.' },
      { target: 'settings.reserve', title: 'Exalted reserve', text: 'Exalted Orbs you keep for small trades and crafting. Conversion advice never touches them.' },
      { target: 'settings.loot', title: 'Sell bar', text: 'A drop is worth listing when it is worth at least this many Ex. Below it: vendor. One value for the site: Loot, the loot filter highlights and Decide\'s vendor line.' },
      { target: 'settings.rules', title: 'Rules', text: 'The thresholds behind every verdict and Focus filter: leagues needed, agreement, the rise and fall that count, liquidity. The context bar\'s Rules edits the same values; Today and Telegram use them too.' },
      { target: 'settings.save', title: 'Save', text: 'Nothing changes until you save. "Discard changes" goes back to what is stored.' },
      { target: 'settings.telegram', title: 'Telegram', text: 'Link a chat with the bot to get alerts there and use its commands, e.g. to update holdings from your phone. /lang ru or /lang en switches the language of its replies and alerts, /unit ex or /unit div the currency it counts in.' },
      { target: 'settings.push', title: 'Notifications', text: 'System notifications from this browser or phone, even with the tab closed. Turn them on per device and press "Send test".' },
    ],
    scenarios: [
      {
        title: 'Setting up before 1.0 launches',
        text: 'Before 11 December: set the planned start to the launch time, add a "Campaign done" milestone at the day you expect to finish, '
          + 'pick accumulate, and set a low sell bar since you start with nothing.',
        show: [
          { target: 'settings.start', title: 'Set the launch time', text: '1.0 launches on 11 December (PST). Enter it here in Tbilisi time; Today then counts down and shows the launch playbook.' },
          { target: 'settings.milestones', title: 'Add your campaign milestone', text: 'You play the campaign slowly: add "Campaign done" at the league day you expect, e.g. day 14. Advice then looks no further than that.' },
          { target: 'settings.objective', title: 'Accumulate', text: 'With zero wealth, accumulate is the right goal: sell what will fall, convert spare Ex, buy only what reliably rises.' },
          { target: 'settings.loot', title: 'Low sell bar early', text: 'Early on even 5–10 Ex is worth listing in your Merchant tab. Raise it later when your time is worth more.' },
          { target: 'settings.save', title: 'Save', text: 'Press Save, then open Today.' },
        ],
      },
      {
        title: 'Finished the campaign, starting maps',
        text: 'Update your level and move to the next milestone: advice now looks further ahead, and loot advice starts showing endgame drops.',
        show: [
          { target: 'settings.level', title: 'Update your level', text: 'Enter your current level. Loot and the filter now include drops up to your level + 10, and filter strictness rises from level 65.' },
          { target: 'settings.milestones', title: 'Next milestone', text: 'Remove "Campaign done" or add the next one (e.g. "Pinnacle bosses" at day 40) so the horizon moves forward.' },
          { target: 'settings.loot', title: 'Raise the sell bar', text: 'With more drops and more wealth, a higher bar (20–50 Ex) keeps the sell list short.' },
        ],
      },
      {
        title: 'Taking a break or stopping soon',
        text: 'Set the stop day to your last day: nothing is suggested to hold past it, so advice turns to selling at the right time.',
        show: [
          { target: 'settings.stop', title: 'Set your stop day', text: 'Enter the league day you stop. Buys that pay off only after it disappear; holdings are timed to sell before it.' },
          { target: 'settings.objective', title: 'Preserve', text: 'If you just want to keep what you have, switch to preserve: only protective sells and conversions.' },
          { target: 'settings.push', title: 'Alerts while away', text: 'Turn on notifications or Telegram so a "sell now" reaches you without opening the site.' },
        ],
      },
      {
        title: 'Spending everything on the character',
        text: 'Pick burn: Today stops suggesting buys, sells and conversions until you switch back.',
        show: ['settings.objective', 'settings.save'],
      },
    ],
    related: [
      { route: '/', label: 'Today', why: 'reads the horizon, objective, reserve and actions per session' },
      { route: '/loot', label: 'Loot', why: 'reads your level and sell bar' },
      { route: '/decide', label: 'Decide', why: 'vendors what is below your sell bar' },
      { route: '/stash', label: 'Stash', why: 'the other input advice needs: what you hold' },
    ],
  },
  {
    key: 'data',
    route: '/data',
    title: 'Data health',
    group: 'setup',
    question: 'Is the data behind every page fresh, or is something behind?',
    tagline: 'One glance tells you whether to trust today\'s numbers.',
    what: 'Every background source the site reads (the official exchange history, poe.ninja, poe2scout, game data, the loot filter), '
      + 'its state, how new its newest data is, when it last ran, how often it refreshes, and any holes or the last error.',
    why: 'Advice is only as fresh as its data. If the exchange history is behind, Today and Market show old prices; if poe.ninja is '
      + 'failing, unique prices on Loot and Uniques are stale. The header shows "data behind: n" and links here when that happens.',
    cadence: 'when the header shows "data behind", or when a chart looks stuck',
    howTo: [
      'Read the summary line: "Everything is up to date" means you can trust every page.',
      'Look at the State column: up to date, behind, failing or no data yet.',
      'Check Newest data for the source behind the page you were on.',
      'Read Holes / last error to see what is missing and why.',
      'Wait: after downtime each source fills in what it missed on its own.',
    ],
    steps: [
      { target: 'data.summary', title: 'The verdict', text: 'One line: everything up to date, or how many sources need attention.' },
      { target: 'data.catchup', title: 'It heals itself', text: 'After downtime the exchange history fetches every missing hour and poe2scout every missing day. Only poe.ninja keeps no history, so its hourly snapshots stay holed.' },
      { target: 'data.state', title: 'State', text: 'up to date (green), behind (amber), failing (red) or no data yet. Hover a badge for what it means.' },
      { target: 'data.newest', title: 'Newest data', text: 'How old the newest stored data is. Exchange history 1–2 hours behind is normal: GGG publishes each hour after it ends.' },
      { target: 'data.holes', title: 'Holes and errors', text: 'Missing stretches, or the last error with when it happened. A rate limit or a GGG outage shows here.' },
    ],
    scenarios: [
      {
        title: 'The header says "data behind"',
        text: 'Find the amber or red row, read its error, and check which pages use it before you act on their numbers.',
        show: [
          { target: 'data.state', title: 'Find the bad row', text: 'Look for "behind" or "failing" in the State column.' },
          { target: 'data.holes', title: 'Read why', text: 'The last error says what went wrong. Most fix themselves on the next run.' },
        ],
      },
      {
        title: 'A chart looks stuck',
        text: 'Check Newest data for the exchange history. If it is hours old, prices on Market, Overview and Item pages are old too.',
        show: ['data.newest', 'data.catchup'],
      },
      {
        title: 'Launch day',
        text: 'On 1.0 launch the new league appears once its first hours are published; until then sources show "no data yet". That is expected.',
        show: ['data.summary', 'data.state'],
      },
    ],
    related: [
      { route: '/overview', label: 'Overview', why: 'the market pages these sources feed' },
      { route: '/settings', label: 'Settings', why: 'the planned league appears once its data does' },
    ],
  },
];

export const SETUP_TERMS_EN: Record<string, Term> = {
  plannedLeague: { term: 'Planned league name', what: 'The name shown for the next league until it appears in the exchange data.' },
  plannedStart: { term: 'Planned start', what: 'When the next league launches. Before it, advice is the launch playbook and the league day counts down.' },
  characterLevel: { term: 'Character level', what: 'Your level. Loot advice and the loot filter show only what can drop up to your level + 10.',
    use: 'Update it as you level; leave it empty to see everything, endgame drops included.' },
  telegram: { term: 'Telegram', what: 'A bot that sends your alerts to a linked chat and answers commands for your account. /lang ru or /lang en sets the language of its replies, /unit ex or /unit div the currency it counts in.' },
  push: { term: 'Notifications (web push)', what: 'Alerts as system notifications on this browser or phone, even when the tab is closed. Turned on per device.' },
  dataSource: { term: 'Source', what: 'A background job that fetches one kind of data: exchange history, poe.ninja, poe2scout, game data or the loot filter.' },
  sourceState: { term: 'State', what: 'Whether the source is up to date, behind, failing or still waiting for its first data.' },
  state_ok: { term: 'up to date', what: 'The source ran recently and its newest data is as fresh as it can be.' },
  state_behind: { term: 'behind', what: 'Its newest data is older than it should be. Pages using it show older numbers.',
    use: 'Usually catches up by itself; treat prices from it as older than they look.' },
  state_failing: { term: 'failing', what: 'Its last runs failed. The last error says why.',
    use: 'Do not trust fresh-looking numbers from this source until it recovers.' },
  state_waiting: { term: 'no data yet', what: 'The source has not stored anything yet, e.g. a new league before its first hour is published.' },
  newestData: { term: 'Newest data', what: 'The time of the newest data the source has stored, and how long ago that was.' },
  lastRun: { term: 'Last run', what: 'When the source last finished a run successfully.' },
  refreshEvery: { term: 'Refreshed', what: 'How often the source runs.' },
  holes: { term: 'Holes / last error', what: 'Stretches of missing data, or the last error and when it happened.' },
  dataAge: { term: 'Data age', what: 'When the numbers on this part were computed, in Tbilisi time. Turns amber when more than three hours old.' },
  pastLeagueLine: { term: 'Past league line', what: 'One past league\'s price path by league day. Click to hide or show it.' },
  currentLeagueLine: { term: 'This league (now)', what: 'The live league\'s price path so far, drawn bold.' },
  adviceNow: { term: 'now', what: 'Advice for the live league at its current league day.' },
  adviceBuy: { term: 'Buy / hold', what: 'Items that rose against {Us} from this phase to your horizon in most past leagues.',
    use: 'Candidates, not orders: open the item and check its liquidity first.' },
  adviceSell: { term: 'Sell / convert', what: 'Items that fell against {Us} from this phase to your horizon in most past leagues.',
    use: 'If you hold any, sell or convert them to {Us}.' },
  span: { term: 'Span', what: 'The stretch of league age a prediction covers: from one phase to a later one.' },
  predicted: { term: 'Predicted', what: 'The move the other past leagues predicted (their median), in {Us}.' },
  actual: { term: 'Actual', what: 'What the price really did in that league over the span, in {Us}.' },
  result: { term: 'Result', what: 'Whether the predicted direction was right; "in range" when the outcome fell inside the other leagues\' worst..best.' },
  pickList: { term: 'List', what: 'Which advice list the pick came from.' },
  pickSide: { term: 'Side', what: 'buy: hold it for the rise. sell: get out before the fall.' },
  pickGain: { term: 'Gain', what: 'What following the pick earned (or saved), after buying and selling costs.' },
  paidOff: { term: 'Paid off', what: 'Whether following the pick beat doing nothing, after costs.' },
};

export const SETUP_PAGES: readonly PageHelp[] = dict<readonly PageHelp[]>({ en: SETUP_PAGES_EN, ru: SETUP_PAGES_RU });
export const SETUP_TERMS: Record<string, Term> = dict<Record<string, Term>>({ en: SETUP_TERMS_EN, ru: SETUP_TERMS_RU });
