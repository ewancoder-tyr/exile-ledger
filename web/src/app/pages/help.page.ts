import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { glossaryList } from '../help/glossary';
import type { PageHelp } from '../help/help.types';
import { GROUPS, PAGES } from '../help/registry';
import { TOOLS } from '../help/tools';
import { TourService } from '../help/tour';
import { matchesAll, searchTerms } from '../core/search';
import { RU, dict, plural } from '../core/i18n';
import { withUnit } from '../core/unit';

type Question = { q: string; page: string; look: string };
type Decision = { signal: string; act: string; where: string };
type Feature = { icon: string; title: string; text: string; page: string };

/** "I want to know…" → the page that answers it. Order: most frequent first. */
export const QUESTIONS: readonly Question[] = dict<readonly Question[]>({
  en: [
    { q: 'What should I do this session?', page: 'today', look: '"Do this session": the cards, most valuable first. Do them, close the tab.' },
    { q: 'I just picked up a drop. Is it worth anything?', page: 'loot', look: 'Ctrl+C the item in game, paste it into "Price check". Sell, keep or vendor in one line.' },
    { q: 'Should I sell or keep what I already own?', page: 'decide', look: 'Tick "only what I hold" and read the Verdict and Why columns.' },
    { q: 'Divines or Exalts: which should my wealth sit in?', page: 'hold', look: 'The verdict sentence on top and the highlighted "best" row. Divine, Exalted and Chaos are pinned.' },
    { q: 'What is moving in the market right now?', page: 'overview', look: 'Top gainers, losers and volume leaders; switch the window between 1h, 24h and 7d.' },
    { q: 'Find liquid items that usually rise from here', page: 'market', look: 'Switch to Focus (thin markets hidden by the liquidity rule), sort by "Expected", check Confidence.' },
    { q: 'What is this unique worth, and was it more last week?', page: 'uniques', look: 'Search it, click the row: price, listings, day-by-day chart, past leagues.' },
    { q: 'What usually happens to an item between day 7 and day 30?', page: 'plan', look: 'Set the span in the context bar (day 7–14 → day 14–30), search the item, read Expected and its range.' },
    { q: 'Everything about one item', page: 'item', look: 'Click any item name anywhere: candles, past-league curves, its own track record.' },
    { q: 'Can I trust these numbers?', page: 'track-record', look: '"Direction right" and the "80% band" for the span you care about.' },
    { q: 'The league is over. What keeps value in Standard?', page: 'longterm', look: '"Stores of value" vs "Value bleeders" at your horizon; mind nEff.' },
    { q: 'How do I tell the site my plan, level and thresholds?', page: 'settings', look: 'Milestones and stop day set the horizon; the sell bar and the rules are in Settings and in the context bar\'s Rules.' },
    { q: 'The numbers look stale. Is something broken?', page: 'data', look: 'The State column: anything not "ok" says what is behind and why.' },
  ],
  ru: [
    { q: 'Что делать в эту сессию?', page: 'today', look: '«Сделать в эту сессию»: карточки, самые ценные первыми. Выполните их и закройте вкладку.' },
    { q: 'Я только что подобрал дроп. Он чего-то стоит?', page: 'loot', look: 'Ctrl+C на предмете в игре, вставьте в «Проверку цены». Продать, оставить или торговцу — в одной строке.' },
    { q: 'Продать или оставить то, что у меня уже есть?', page: 'decide', look: 'Отметьте «только то, что у меня есть» и читайте столбцы «Вердикт» и «Почему».' },
    { q: 'Divine или Exalted: в чём держать капитал?', page: 'hold', look: 'Фраза-вердикт сверху и подсвеченная строка «лучшее». Divine, Exalted и Chaos закреплены.' },
    { q: 'Что сейчас движется на рынке?', page: 'overview', look: 'Лидеры роста, падения и объёма; переключайте окно между 1ч, 24ч и 7д.' },
    { q: 'Найти ликвидные предметы, которые отсюда обычно растут', page: 'market', look: 'Включите «Фокус» (тонкие рынки скрыты правилом ликвидности), отсортируйте по «Ожидаемому», проверьте уверенность.' },
    { q: 'Сколько стоит этот уникальный предмет и был ли он дороже на прошлой неделе?', page: 'uniques', look: 'Найдите его и нажмите на строку: цена, предложения, график по дням, прошлые лиги.' },
    { q: 'Что обычно происходит с предметом между 7-м и 30-м днём?', page: 'plan', look: 'Задайте период в панели контекста (день 7–14 → день 14–30), найдите предмет, читайте «Ожидаемое» и его диапазон.' },
    { q: 'Всё об одном предмете', page: 'item', look: 'Нажмите на название любого предмета где угодно: свечи, кривые прошлых лиг, его собственная точность.' },
    { q: 'Можно ли верить этим числам?', page: 'track-record', look: '«Направление верно» и «полоса 80%» для нужного вам периода.' },
    { q: 'Лига закончилась. Что сохраняет стоимость в Standard?', page: 'longterm', look: '«Средства сбережения» против «Теряющих стоимость» на вашем горизонте; следите за nEff.' },
    { q: 'Как сообщить сайту мой план, уровень и пороги?', page: 'settings', look: 'Этапы и день остановки задают горизонт; порог продажи и правила — в Настройках и в «Правилах» панели контекста.' },
    { q: 'Числа выглядят устаревшими. Что-то сломалось?', page: 'data', look: 'Столбец «Состояние»: всё, что не «ok», говорит, что отстаёт и почему.' },
  ],
});

/** Signal on the site → what to do about it. */
export const DECISIONS: readonly Decision[] = dict<readonly Decision[]>({
  en: [
    { signal: 'A "convert" card, or Exalted falling against Divine', act: 'Convert spare Ex above your Exalted reserve into Divines this session.', where: 'today' },
    { signal: '"Sell now" on something you hold', act: 'List it this session: history says it falls by your horizon.', where: 'decide' },
    { signal: '"Hold, sell later" with a "Sell around" phase', act: 'Keep it. Come back in that phase and sell then.', where: 'decide' },
    { signal: '"Vendor"', act: 'Do not spend time listing it: sell it to an NPC or leave it on the floor.', where: 'loot' },
    { signal: '"Check by hand" or a "suspect" tag', act: 'Too few listings to trust: look it up on the trade site before you price it.', where: 'loot' },
    { signal: '"Buy" in Today or Decide', act: 'Only with spare {Us}, at most a fifth of your wealth in one item, and only if the market is liquid.', where: 'decide' },
    { signal: 'Nothing beats {Us} in "Where to hold"', act: 'Keep {Us}. That is the default answer and usually the right one.', where: 'hold' },
    { signal: 'A wide 80% band, "few checks" or "unvalidated"', act: 'Act on direction only, and in small size. The number is a rough prior.', where: 'track-record' },
    { signal: 'A "patch" tag on an item', act: 'The game changed it: its past leagues may not apply. Trust its history less.', where: 'item' },
    { signal: 'Burn mode banner on Today', act: 'You told Settings you are spending freely. Switch the objective back to get advice.', where: 'settings' },
  ],
  ru: [
    { signal: 'Карточка «обменять» или Exalted дешевеет к Divine', act: 'В эту сессию обменяйте лишние Ex сверх запаса Exalted на Divine.', where: 'today' },
    { signal: '«Продать сейчас» на том, что у вас есть', act: 'Выставьте в эту сессию: по истории он дешевеет к вашему горизонту.', where: 'decide' },
    { signal: '«Держать, продать позже» с фазой «Продать около»', act: 'Держите. Вернитесь в этой фазе и продайте тогда.', where: 'decide' },
    { signal: '«Торговцу»', act: 'Не тратьте время на выставление: продайте NPC или оставьте на полу.', where: 'loot' },
    { signal: '«Проверить вручную» или метка «подозрительно»', act: 'Слишком мало предложений, чтобы доверять: найдите на сайте торговли, прежде чем назначать цену.', where: 'loot' },
    { signal: '«Купить» в «Сегодня» или «Решить»', act: 'Только на свободные {U1}, не больше пятой части капитала в один предмет и только на ликвидном рынке.', where: 'decide' },
    { signal: 'В «Где хранить» ничто не лучше {U1}', act: 'Держите {U1}. Это ответ по умолчанию и обычно верный.', where: 'hold' },
    { signal: 'Широкая полоса 80%, «мало проверок» или «не проверено»', act: 'Следуйте только направлению и малым объёмом. Число — грубый приор.', where: 'track-record' },
    { signal: 'Метка «патч» на предмете', act: 'Игра его изменила: прошлые лиги могут не подходить. Доверяйте его истории меньше.', where: 'item' },
    { signal: 'Баннер режима трат на «Сегодня»', act: 'Вы указали в Настройках, что свободно тратите. Верните прежнюю цель, чтобы снова получать советы.', where: 'settings' },
  ],
});

/** Feature tiles for the advertisement-style showcase. */
export const FEATURES: readonly Feature[] = dict<readonly Feature[]>({
  en: [
    { icon: '⚔', title: 'A to-do list, not a spreadsheet', text: 'Today turns the whole market into two or three trades sized to your stash. Do them, go back to slaying.', page: 'today' },
    { icon: '⚖', title: 'One yardstick for everything', text: 'One "Expected" number per item, the same on every page, and one set of rules: currency, a Mageblood and a white base judged the same way.', page: 'decide' },
    { icon: '✦', title: 'Ctrl+C, Ctrl+V, done', text: 'Paste any drop: sell, keep or vendor, with its price and listings. No trade-site tab needed for the obvious ones.', page: 'loot' },
    { icon: '☼', title: 'A loot filter that knows prices', text: 'NeverSink\'s filter plus value highlights from today\'s prices and your level. Regenerate daily, one click.', page: 'loot' },
    { icon: '✎', title: 'Your stash in seconds', text: 'Paste a list, an in-game copy, or let any image-reading AI read your stash screenshots with the prompt provided.', page: 'stash' },
    { icon: '◈', title: 'The whole exchange on one screen', text: 'Every currency with 1h/24h/7d change, volume, stock, RSI and its past-league prior. Filter chips and saved views.', page: 'market' },
    { icon: '♛', title: 'Every unique, priced', text: 'Listings, level, drop level, a 7-day sparkline and a day-by-day chart against past leagues.', page: 'uniques' },
    { icon: '☍', title: 'Leagues have seasons', text: 'See what rose and what fell between any two phases of past leagues, plus a heatmap of every item\'s lifecycle.', page: 'plan' },
    { icon: '⛁', title: 'Park your wealth where it keeps', text: 'Divine, Exalted, Chaos and anything else, ranked by purchasing power after switching costs.', page: 'hold' },
    { icon: '✔', title: 'Graded on its own homework', text: 'Every prediction rule re-run on past leagues and scored: direction right, 80% band, buy picks paid off.', page: 'track-record' },
    { icon: '∞', title: 'Life after the league', text: 'Which assets keep their value in the permanent league, and what league starts and ends do to them.', page: 'longterm' },
    { icon: '✉', title: 'Alerts in your pocket', text: 'Telegram and browser push, so a convert or sell-early signal reaches you mid-map.', page: 'settings' },
  ],
  ru: [
    { icon: '⚔', title: 'Список дел, а не таблица', text: '«Сегодня» превращает весь рынок в две-три сделки с учётом вашего тайника. Сделайте их и возвращайтесь к резне.', page: 'today' },
    { icon: '⚖', title: 'Одно мерило для всего', text: 'Одно число «Ожидаемое» на предмет, одинаковое на всех страницах, и один набор правил: валюта, Mageblood и белая база судятся одинаково.', page: 'decide' },
    { icon: '✦', title: 'Ctrl+C, Ctrl+V, готово', text: 'Вставьте любой дроп: продать, оставить или торговцу, с ценой и числом предложений. Для очевидных случаев сайт торговли не нужен.', page: 'loot' },
    { icon: '☼', title: 'Фильтр добычи, знающий цены', text: 'Фильтр NeverSink плюс подсветка ценности по сегодняшним ценам и вашему уровню. Обновляйте ежедневно, в один клик.', page: 'loot' },
    { icon: '✎', title: 'Тайник за секунды', text: 'Вставьте список, копию из игры или дайте любому ИИ, читающему изображения, разобрать скриншоты тайника по готовому промпту.', page: 'stash' },
    { icon: '◈', title: 'Вся биржа на одном экране', text: 'Каждая валюта с изменением за 1ч/24ч/7д, объёмом, запасом, RSI и приором прошлых лиг. Фильтры и сохранённые виды.', page: 'market' },
    { icon: '♛', title: 'Цена каждого уникального предмета', text: 'Предложения, уровень, уровень дропа, спарклайн за 7 дней и график по дням в сравнении с прошлыми лигами.', page: 'uniques' },
    { icon: '☍', title: 'У лиг есть времена года', text: 'Что росло и что падало между любыми двумя фазами прошлых лиг, плюс тепловая карта жизненного цикла каждого предмета.', page: 'plan' },
    { icon: '⛁', title: 'Храните капитал там, где он цел', text: 'Divine, Exalted, Chaos и всё остальное по покупательной способности после стоимости перехода.', page: 'hold' },
    { icon: '✔', title: 'Сам проверяет свою домашку', text: 'Каждое правило прогноза перезапущено на прошлых лигах и оценено: направление верно, полоса 80%, окупились ли покупки.', page: 'track-record' },
    { icon: '∞', title: 'Жизнь после лиги', text: 'Какие активы сохраняют стоимость в постоянной лиге и что с ними делают старт и конец лиг.', page: 'longterm' },
    { icon: '✉', title: 'Сигналы в кармане', text: 'Telegram и push в браузере: сигнал обменять или продать раньше дойдёт до вас посреди карты.', page: 'settings' },
  ],
});

const T = dict({
  en: {
    openToday: 'Open Today', startHere: 'Start here', everyPage: 'Every page', features: 'Features', glossary: 'Glossary',
    onThisPage: 'On this page:', routine: 'Your routine', whichPage: 'Which page answers my question', decisions: 'Decisions from data',
    moving: 'Moving around', trust: 'How far to trust it',
    tools: 'Tools next to this site', toolsWho: 'Who answers what', toolsHere: 'Already on this site (from the overlays)',
    platform: 'Runs on', useFor: 'Use it for', install: 'Install', firstRun: 'First run', toolFeatures: 'Features and keys', tips: 'Tips',
    download: 'Download', question: 'Question', answer: 'Use',
    whichPageQ: 'Which page answers my question?', iWant: 'I want to know…', goTo: 'Go to', lookAt: 'Look at',
    decisionsLead: 'What to do when the site shows you a signal. The default answer, when nothing clears the bar, is: keep {Us} and play.',
    whenSee: 'When you see', doThis: 'Do this', where: 'Where',
    everyPageFirst: 'Every page, most important first', signedIn: 'signed in',
    howToSummary: (steps: number, scenarios: number) => `How to use it (${steps} steps) · ${scenarios} scenarios`,
    open: (title: string) => `Open ${title}`, opensFromName: 'Opens from any item name', tour: '▶ Tour',
    tourOf: (title: string) => `${title} tour`,
    everything: 'Everything it does for you',
    search: 'Search', searchPh: 'RSI, nEff, purchasing…', termCount: (n: number) => `${n} terms`, noMatch: 'no term matches',
  },
  ru: {
    openToday: 'Открыть «Сегодня»', startHere: 'С чего начать', everyPage: 'Все страницы', features: 'Возможности', glossary: 'Глоссарий',
    onThisPage: 'На этой странице:', routine: 'Ваш распорядок', whichPage: 'Какая страница отвечает на мой вопрос', decisions: 'Решения по данным',
    moving: 'Навигация', trust: 'Насколько этому верить',
    tools: 'Инструменты рядом с сайтом', toolsWho: 'Кто на что отвечает', toolsHere: 'Уже на этом сайте (из оверлеев)',
    platform: 'Работает на', useFor: 'Для чего', install: 'Установка', firstRun: 'Первый запуск', toolFeatures: 'Возможности и клавиши', tips: 'Советы',
    download: 'Скачать', question: 'Вопрос', answer: 'Что использовать',
    whichPageQ: 'Какая страница отвечает на мой вопрос?', iWant: 'Я хочу знать…', goTo: 'Куда', lookAt: 'Куда смотреть',
    decisionsLead: 'Что делать, когда сайт показывает сигнал. Ответ по умолчанию, когда ничто не проходит порог: держите {U1} и играйте.',
    whenSee: 'Когда видите', doThis: 'Сделайте', where: 'Где',
    everyPageFirst: 'Все страницы, самые важные первыми', signedIn: 'нужен вход',
    howToSummary: (steps, scenarios) => `Как пользоваться (${steps} ${plural(steps, 'шаг', 'шага', 'шагов')}) · ${scenarios} ${plural(scenarios, 'сценарий', 'сценария', 'сценариев')}`,
    open: (title) => `Открыть «${title}»`, opensFromName: 'Открывается из названия любого предмета', tour: '▶ Экскурсия',
    tourOf: (title) => `Экскурсия: ${title}`,
    everything: 'Всё, что он делает для вас',
    search: 'Поиск', searchPh: 'RSI, nEff, покупательная…', termCount: (n) => `${n} ${plural(n, 'термин', 'термина', 'терминов')}`, noMatch: 'ничего не найдено',
  },
});

@Component({
  selector: 'app-help-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styles: `
    section[id] { scroll-margin-top: 110px; }
    .hero { position: relative; overflow: hidden; padding: 28px 26px 24px; margin-bottom: 16px; border: 1px solid var(--rule); border-radius: 4px;
      background: radial-gradient(ellipse at 85% 10%, var(--texture-a), transparent 55%), linear-gradient(160deg, var(--panel-2), var(--panel)); }
    .hero::after { content: ''; position: absolute; right: -40px; bottom: -60px; width: 260px; height: 260px; border-radius: 50%;
      background: radial-gradient(circle, var(--c-band), transparent 70%); animation: glow 6s ease-in-out infinite; }
    @keyframes glow { 50% { opacity: .4; transform: scale(1.08); } }
    .hero h1 { font-size: 1.875rem; margin: 0 0 6px; color: var(--accent); }
    .hero .lead { font-size: 1rem; color: var(--heading); max-width: 820px; line-height: 1.5; }
    .hero .sub { color: var(--muted); max-width: 820px; }
    .hero .cta { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
    .cta a, .cta button { padding: 6px 14px; border-radius: 3px; border: 1px solid var(--accent-border); font-weight: 600; }
    .cta .primary { background: var(--blood); color: var(--on-blood); border-color: var(--blood); }
    .toc { margin: 0 0 16px; font-size: .75rem; }
    h2.big { font-size: 1.25rem; margin: 4px 0 10px; color: var(--heading); }
    .steps { counter-reset: s; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
    .step { counter-increment: s; position: relative; padding: 12px 12px 10px 46px; border: 1px solid var(--border); border-radius: 4px; background: var(--panel); }
    .step::before { content: counter(s); position: absolute; left: 12px; top: 11px; width: 24px; height: 24px; border-radius: 50%;
      display: grid; place-items: center; background: var(--blood); color: var(--on-blood); font: 600 .8125rem var(--display); }
    .step strong { color: var(--heading); display: block; margin-bottom: 2px; }
    .routine { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
    .when { border-top: 3px solid var(--accent); background: var(--panel); border-radius: 0 0 4px 4px; padding: 10px 12px; border-left: 1px solid var(--border);
      border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
    .when h3 { color: var(--accent); }
    .when ul { margin: 0; padding-left: 18px; line-height: 1.55; }
    table.grid td { white-space: normal; vertical-align: top; }
    table.grid td.q { font-weight: 600; color: var(--heading); width: 32%; }
    .group { margin: 18px 0 8px; display: flex; gap: 10px; align-items: baseline; }
    .group h3 { font-size: .8125rem; color: var(--accent); margin: 0; }
    .pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
    .pg { border: 1px solid var(--border); border-radius: 4px; background: var(--panel); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
    .pg .rank { font: .6875rem var(--mono); color: var(--muted); }
    .pg h4 { margin: 0; font: 600 1rem var(--display); color: var(--heading); }
    .pg .question { color: var(--accent); font-style: italic; }
    .pg details summary { cursor: pointer; color: var(--ex); font-size: .75rem; }
    .pg ol { margin: 4px 0; padding-left: 18px; font-size: .75rem; line-height: 1.5; }
    .pg .cad { font-size: .75rem; color: var(--muted); }
    .pg .acts { display: flex; gap: 8px; margin-top: auto; padding-top: 4px; align-items: center; }
    .pg .tag { font: .625rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--ex-border); color: var(--ex); }
    .features { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }
    .ft { position: relative; overflow: hidden; padding: 16px 14px 12px; border: 1px solid var(--accent-border); border-radius: 6px;
      background: linear-gradient(150deg, var(--best-bg), var(--panel) 60%); transition: transform .18s ease, box-shadow .18s ease; }
    .ft:hover { transform: translateY(-3px); box-shadow: 0 10px 24px var(--shadow); }
    .ft .ic { font-size: 1.625rem; color: var(--accent); line-height: 1; }
    .ft h4 { margin: 8px 0 4px; font: 600 1rem var(--display); color: var(--heading); }
    .ft p { font-size: .75rem; line-height: 1.5; margin-bottom: 6px; }
    .dec td.s { font-weight: 600; color: var(--heading); width: 30%; }
    .nav-tips { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 8px 18px; }
    .nav-tips div { line-height: 1.5; }
    .nav-tips b { color: var(--accent); }
    .tools { display: grid; gap: 10px; margin: 14px 0; }
    .tool { border: 1px solid var(--border); border-radius: 4px; background: var(--panel); padding: 10px 14px; }
    .tool summary { cursor: pointer; line-height: 1.5; }
    .tool .tname { font: 600 1rem var(--display); color: var(--heading); margin-right: 8px; }
    .tool h4 { margin: 10px 0 4px; color: var(--accent); font-size: .8125rem; }
    .tool ol, .tool ul { margin: 0; padding-left: 18px; line-height: 1.5; }
    .tool .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
    .tool kbd { font: .6875rem var(--mono); color: var(--ex); }
    .gl { columns: 2 380px; column-gap: 24px; }
    .gl div { break-inside: avoid; margin-bottom: 8px; line-height: 1.45; }
    .gl b { color: var(--accent); }
    .gl .use { color: var(--muted); }
  `,
  template: `
    <section class="hero">
      <h1>exile-ledger</h1>
      @if (ru) {
        <p class="lead">Тихий советник по рынку Path of Exile 2. Он читает официальную историю биржи валют и каждую прошлую лигу
          и в нескольких строках говорит, что продать, что оставить, что обменять и где ваш капитал в наибольшей безопасности.</p>
        <p class="sub">Только советы: сайт никогда не касается игры, и каждую заявку вы ставите сами. Сделан для неспешного игрока, который
          хочет разбогатеть, не живя во вкладке торговли.</p>
      } @else {
        <p class="lead">Your quiet market advisor for Path of Exile 2. It reads the official Currency Exchange history and every past league,
          and tells you, in a few lines, what to sell, what to keep, what to convert and where your wealth is safest.</p>
        <p class="sub">Advice only: the site never touches the game and you place every order yourself. Built for a slow player who wants to
          get rich without living in the trade tab.</p>
      }
      <div class="cta">
        <a class="primary" routerLink="/">{{ t.openToday }}</a>
        <a href="#start">{{ t.startHere }}</a>
        <a href="#pages">{{ t.everyPage }}</a>
        <a href="#features">{{ t.features }}</a>
        <a href="#tools">{{ t.tools }}</a>
        <a href="#glossary">{{ t.glossary }}</a>
      </div>
    </section>

    <div class="toc muted">
      {{ t.onThisPage }} <a href="#start">{{ t.startHere }}</a> · <a href="#routine">{{ t.routine }}</a> · <a href="#questions">{{ t.whichPage }}</a>
      · <a href="#decisions">{{ t.decisions }}</a> · <a href="#moving">{{ t.moving }}</a> · <a href="#pages">{{ t.everyPage }}</a>
      · <a href="#features">{{ t.features }}</a> · <a href="#tools">{{ t.tools }}</a> · <a href="#trust">{{ t.trust }}</a> · <a href="#glossary">{{ t.glossary }}</a>
    </div>

    <section class="panel" id="start">
      @if (ru) {
        <h2 class="big">С чего начать: десять минут, один раз</h2>
        <div class="steps">
          <div class="step"><strong>Войдите</strong> Справа вверху, через Google. Страницы рынка работают и без входа; тайнику, плану и «Сегодня» он нужен.</div>
          <div class="step"><strong>Расскажите свой план</strong> В <a routerLink="/settings">Настройках</a>: старт лиги, этап-другой
            («Кампания пройдена» к 10-му дню), день остановки, цель <em>накопление</em> и порог добычи в Ex.</div>
          <div class="step"><strong>Возьмите фильтр добычи</strong> На странице <a routerLink="/loot">«Добыча»</a> скачайте фильтр (или установите)
            и выберите его в игре. Обновляйте ежедневно: цены меняются.</div>
          <div class="step"><strong>Внесите тайник</strong> Когда появится валюта, вставьте её на странице <a routerLink="/stash">«Тайник»</a>.
            Обновляйте раз в несколько дней: советы рассчитываются от него.</div>
          <div class="step"><strong>Каждую сессию открывайте «Сегодня»</strong> <a routerLink="/">«Сегодня»</a> показывает несколько сделок,
            стоящих вашего времени, самые ценные первыми. Сделайте их и играйте.</div>
          <div class="step"><strong>По желанию: уведомления</strong> Подключите Telegram или push в браузере в <a routerLink="/settings">Настройках</a>,
            чтобы получать сигналы обменять или продать раньше прямо во время игры.</div>
          <div class="step"><strong>Язык</strong> Флажки в шапке переключают язык (English, русский). Названия предметов, валют, баз,
            уникальных предметов и модов намеренно остаются на английском: на сайте торговли и на бирже их ищут по английским названиям.</div>
        </div>
      } @else {
        <h2 class="big">Start here: ten minutes, once</h2>
        <div class="steps">
          <div class="step"><strong>Sign in</strong> Top right, with Google. Market pages work without it; your stash, plan and Today need it.</div>
          <div class="step"><strong>Tell it your plan</strong> In <a routerLink="/settings">Settings</a>: the league start, a milestone or two
            ("Campaign done" by day 10), your stop day, objective <em>accumulate</em>, and your loot threshold in Ex.</div>
          <div class="step"><strong>Get the loot filter</strong> On <a routerLink="/loot">Loot</a>, download the filter (or install it) and
            select it in game. Regenerate it daily: prices move.</div>
          <div class="step"><strong>Enter your stash</strong> Once you have currency, paste it on <a routerLink="/stash">Stash</a>. Update it
            every few days; advice is sized to it.</div>
          <div class="step"><strong>Open Today each session</strong> <a routerLink="/">Today</a> lists the few trades worth your time, most
            valuable first. Do them and play.</div>
          <div class="step"><strong>Optional: alerts</strong> Connect Telegram or browser push in <a routerLink="/settings">Settings</a> to get
            convert and sell-early signals while you play.</div>
          <div class="step"><strong>Language</strong> The flags in the header switch the language (English, Russian). Item, currency, base,
            unique and mod names stay in English on purpose: the trade site and the exchange are searched by their English names.</div>
        </div>
      }
    </section>

    <section class="panel" id="routine">
      <h2 class="big">{{ t.routine }}</h2>
      @if (ru) {
        <div class="routine">
          <div class="when"><h3>Каждую сессию · 2 минуты</h3><ul>
            <li><a routerLink="/">«Сегодня»</a>: выполните карточки.</li>
            <li><a routerLink="/loot">«Добыча»</a>: вставьте всё, что выглядит ценным.</li></ul></div>
          <div class="when"><h3>Раз в несколько дней</h3><ul>
            <li><a routerLink="/stash">«Тайник»</a>: обновите количества.</li>
            <li><a routerLink="/decide">«Решить»</a> с «только то, что у меня есть»: есть что продать сейчас?</li>
            <li><a routerLink="/loot">«Добыча»</a>: обновите фильтр.</li></ul></div>
          <div class="when"><h3>На каждом этапе</h3><ul>
            <li><a routerLink="/settings">Настройки</a>: уровень, следующий этап.</li>
            <li><a routerLink="/hold">«Где хранить»</a>: всё ещё {{ one }}?</li>
            <li><a routerLink="/plan">«План»</a>: что обычно приносит следующая фаза.</li></ul></div>
          <div class="when"><h3>Из любопытства</h3><ul>
            <li><a routerLink="/overview">«Обзор»</a> и <a routerLink="/market">«Рынок»</a>: что движется.</li>
            <li><a routerLink="/uniques">«Уникальные»</a>: история цены желанного предмета.</li>
            <li><a routerLink="/track-record">«Точность»</a>: прежде чем доверять крупному прогнозу.</li></ul></div>
        </div>
      } @else {
        <div class="routine">
          <div class="when"><h3>Every session · 2 minutes</h3><ul>
            <li><a routerLink="/">Today</a>: do the cards.</li>
            <li><a routerLink="/loot">Loot</a>: paste anything that looks valuable.</li></ul></div>
          <div class="when"><h3>Every few days</h3><ul>
            <li><a routerLink="/stash">Stash</a>: update quantities.</li>
            <li><a routerLink="/decide">Decide</a> with "only what I hold": anything to sell now?</li>
            <li><a routerLink="/loot">Loot</a>: regenerate the filter.</li></ul></div>
          <div class="when"><h3>At each milestone</h3><ul>
            <li><a routerLink="/settings">Settings</a>: level, next milestone.</li>
            <li><a routerLink="/hold">Where to hold</a>: still {{ many }}?</li>
            <li><a routerLink="/plan">Plan ahead</a>: what the next phase usually brings.</li></ul></div>
          <div class="when"><h3>When curious</h3><ul>
            <li><a routerLink="/overview">Overview</a> and <a routerLink="/market">Market</a>: what is moving.</li>
            <li><a routerLink="/uniques">Uniques</a>: price history of a chase item.</li>
            <li><a routerLink="/track-record">Track record</a>: before trusting a big call.</li></ul></div>
        </div>
      }
    </section>

    <section class="panel" id="questions">
      <h2 class="big">{{ t.whichPageQ }}</h2>
      <div class="table-wrap">
        <table class="grid">
          <thead><tr><th>{{ t.iWant }}</th><th>{{ t.goTo }}</th><th>{{ t.lookAt }}</th></tr></thead>
          <tbody>
            @for (x of questions; track x.q) {
              <tr><td class="q">{{ x.q }}</td>
                <td>@if (page(x.page); as p) { <a [routerLink]="link(p)">{{ p.title }}</a> }</td>
                <td>{{ x.look }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel" id="decisions">
      <h2 class="big">{{ t.decisions }}</h2>
      <p class="muted">{{ t.decisionsLead }}</p>
      <div class="table-wrap">
        <table class="grid dec">
          <thead><tr><th>{{ t.whenSee }}</th><th>{{ t.doThis }}</th><th>{{ t.where }}</th></tr></thead>
          <tbody>
            @for (d of decisions; track d.signal) {
              <tr><td class="s">{{ d.signal }}</td><td>{{ d.act }}</td>
                <td>@if (page(d.where); as p) { <a [routerLink]="link(p)">{{ p.title }}</a> }</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel" id="moving">
      <h2 class="big">{{ t.moving }}</h2>
      @if (ru) {
        <div class="nav-tips">
          <div><b>Верхняя панель</b> содержит четыре страницы на каждую сессию («Сегодня», «Решить», «Добыча», «Тайник»), затем два меню:
            <b>«Экономика»</b> (что рынок делает сейчас) и <b>«Исследования»</b> (чему учат прошлые лиги). Страницы из меню показывают соседние
            как вкладки под панелью.</div>
          <div><b>Название любого предмета — ссылка</b> на его страницу (свечи, прошлые лиги, его собственная точность). Маленькая ссылка
            <b>poedb</b> рядом с названием открывает игровую базу данных.</div>
          <div><b>Поле поиска</b> в верхней панели ведёт к любому предмету биржи. <b>⚙</b> содержит Настройки, тему и размер текста.</div>
          <div><b>Флажки</b> в шапке переключают язык. Названия предметов, валют, баз, уникальных предметов и модов намеренно остаются
            на английском: на сайте торговли и на бирже их ищут по английским названиям.</div>
          <div><b>Панель контекста</b> под верхней панелью задаёт, что показывает <em>каждая</em> страница, чтобы никакие две страницы не
            расходились: <b>лигу</b> («Авто» следует за вашей лигой из Настроек; выберите прошлую, чтобы оглянуться назад), <b>период</b>, который
            измеряет каждое число (по умолчанию сейчас → ваш горизонт; выберите, например, день 7–14 → день 30–60, чтобы планировать), и
            <b>правила</b>: порог продажи, нужное число лиг, согласие, значимые рост и падение и линия ликвидности. Один набор на весь сайт
            (при входе сохраняется в профиле).</div>
          <div><b><span class="term">Ожидаемое</span></b> — одно главное число для предмета: одно и то же значение в «Сегодня», «Решить»,
            «Рынке», «Плане» и «Где хранить». Списки ранжируются по нему, кроме «где хранить капитал», который ранжируется по худшей прошлой
            лиге (сначала безопасность). Сырые медианы, диапазоны и покупательная способность остаются в подробных столбцах.</div>
          <div><b>Все данные / Фокус</b>: «Все данные» показывает все столбцы и строки. «Фокус» показывает только выбранные вами для каждой
            таблицы столбцы (кнопка «столбцы»; подробные сначала скрыты) и прячет строки ниже правил; строка над каждой таблицей говорит,
            что скрыто.</div>
          <div><b>У каждой страницы есть руководство</b> (бирюзовое, под заголовком): для чего страница, как ею пользоваться, и кнопки
            «Показать», указывающие на нужное место. <b>✕ Скрыть руководство</b> сворачивает одно; <b>? Руководства вкл./выкл.</b> в панели
            контекста скрывает все. <b>▶ Экскурсия</b> проводит по всей странице; нажмите <b>?</b> на любой странице, чтобы начать её.</div>
          <div><b>Пунктирное подчёркивание</b> отмечает термины с пояснением: наведите на <span class="term">RSI</span>,
            <span class="term">nEff</span> или <span class="term">покупательную способность</span> где угодно, чтобы узнать, что это и как
            этим пользоваться.</div>
          <div><b>Значки в верхней панели</b> предупреждают, когда данные отстают или загрузка истории ещё идёт. Нажмите «данные отстают»,
            чтобы открыть <a routerLink="/data">«Состояние данных»</a>.</div>
        </div>
      } @else {
        <div class="nav-tips">
          <div><b>The top bar</b> has the four pages you use every session (Today, Decide, Loot, Stash), then two menus: <b>Economy</b>
            (what the market does now) and <b>Research</b> (what past leagues teach). Pages in a menu show their siblings as tabs under the bar.</div>
          <div><b>Every item name is a link</b> to its item page (candles, past leagues, its own track record). The small
            <b>poedb</b> link next to a name opens the game database.</div>
          <div><b>The search box</b> in the top bar jumps to any exchange item. <b>⚙</b> holds Settings, the theme and the text size.</div>
          <div><b>The flags</b> in the header switch the language. Item, currency, base, unique and mod names stay in English on purpose:
            the trade site and the exchange are searched by their English names.</div>
          <div><b>The context bar</b> under the top bar sets what <em>every</em> page shows, so no two pages disagree: the <b>League</b>
            (Auto follows your league from Settings; pick a past one to look back), the <b>Span</b> every number measures (now → your horizon
            by default; pick e.g. day 7–14 → day 30–60 to plan ahead), and the <b>Rules</b>: sell bar, leagues needed, agreement, rise and
            fall that count, and the liquidity line. One set for the whole site (saved with your profile when signed in).</div>
          <div><b><span class="term">Expected</span></b> is the one headline number per item: the same value on Today, Decide, Market,
            Plan ahead and Where to hold. Lists rank by it, except "where to keep wealth", which ranks by the worst past league (safety first).
            Raw medians, ranges and purchasing power stay in the detail columns.</div>
          <div><b>Full data / Focus</b>: Full shows every column and row. Focus shows only the columns you picked per table (the
            "columns" button; detail columns start hidden) and hides rows below the rules; a line over each table says what was hidden.</div>
          <div><b>Each page has a guide</b> (teal, under its title): what it is for, how to use it, and "Show me" buttons that point at the
            exact spot. <b>✕ Hide guide</b> folds one away; <b>? Guides on/off</b> in the context bar hides them all. <b>▶ Take the tour</b>
            walks the whole page; press <b>?</b> on any page to start it.</div>
          <div><b>Dotted underlines</b> mark terms with an explanation: hover <span class="term">RSI</span>, <span class="term">nEff</span>
            or <span class="term">Purchasing power</span> anywhere for what it is and how to use it.</div>
          <div><b>The badges in the top bar</b> warn you when data is behind or the backfill is still running. Click "data behind" for
            <a routerLink="/data">Data health</a>.</div>
        </div>
      }
    </section>

    <section id="pages">
      <h2 class="big">{{ t.everyPageFirst }}</h2>
      @for (g of groups; track g.key) {
        <div class="group"><h3>{{ g.label }}</h3><span class="muted">{{ g.blurb }}</span></div>
        <div class="pages">
          @for (p of byGroup(g.key); track p.key) {
            <div class="pg" [id]="p.key">
              <span class="rank">#{{ rank(p) }} · {{ p.cadence }}</span>
              <h4>{{ p.title }} @if (p.personal) { <span class="tag">{{ t.signedIn }}</span> }</h4>
              <div class="question">{{ p.question }}</div>
              <div>{{ p.what }}</div>
              <div class="muted">{{ p.why }}</div>
              <details>
                <summary>{{ t.howToSummary(p.howTo.length, p.scenarios.length) }}</summary>
                <ol>@for (s of p.howTo; track $index) { <li>{{ s }}</li> }</ol>
                @for (s of p.scenarios; track s.title) { <p><strong>{{ s.title }}.</strong> {{ s.text }}</p> }
              </details>
              <div class="acts">
                @if (p.key !== 'item') { <a [routerLink]="link(p)">{{ t.open(p.title) }}</a> }
                @else { <span class="muted">{{ t.opensFromName }}</span> }
                @if (p.key !== 'item') { <button type="button" (click)="tour(p)">{{ t.tour }}</button> }
              </div>
            </div>
          }
        </div>
      }
    </section>

    <section id="features">
      <h2 class="big" style="margin-top: 22px">{{ t.everything }}</h2>
      <div class="features">
        @for (f of features; track f.title) {
          <div class="ft">
            <div class="ic" aria-hidden="true">{{ f.icon }}</div>
            <h4>{{ f.title }}</h4>
            <p>{{ f.text }}</p>
            @if (page(f.page); as p) { <a [routerLink]="link(p)">{{ p.title }} →</a> }
          </div>
        }
      </div>
    </section>

    <section class="panel" id="tools" style="margin-top: 16px">
      <h2 class="big">{{ t.tools }}</h2>
      <p>{{ tools.intro }}</p>
      <h3>{{ t.toolsWho }}</h3>
      <table class="grid">
        <thead><tr><th>{{ t.question }}</th><th>{{ t.answer }}</th></tr></thead>
        <tbody>
          @for (w of tools.who; track $index) {
            <tr><td class="q">{{ w.q }}</td><td>@if (w.route) { <a [routerLink]="w.route">{{ w.use }}</a> } @else { {{ w.use }} }</td></tr>
          }
        </tbody>
      </table>
      <h3>{{ t.toolsHere }}</h3>
      <div class="nav-tips">
        @for (h of tools.here; track $index) { <div><a [routerLink]="h.route"><b>{{ h.name }}</b></a>: {{ h.text }}</div> }
      </div>
      <div class="tools">
        @for (g of tools.tools; track g.key) {
          <details class="tool" [id]="'tool-' + g.key">
            <summary><span class="tname">{{ g.name }}</span> <span class="muted">{{ g.tagline }}</span></summary>
            <p><b>{{ t.platform }}:</b> {{ g.platform }} · <a [href]="g.url" target="_blank" rel="noopener">{{ t.download }}</a></p>
            <p><b>{{ t.useFor }}:</b> {{ g.useFor }}</p>
            <div class="cols">
              <div><h4>{{ t.install }}</h4><ol>@for (x of g.install; track $index) { <li>{{ x }}</li> }</ol></div>
              <div><h4>{{ t.firstRun }}</h4><ol>@for (x of g.firstRun; track $index) { <li>{{ x }}</li> }</ol></div>
            </div>
            <h4>{{ t.toolFeatures }}</h4>
            <table class="grid">
              <tbody>
                @for (f of g.features; track $index) {
                  <tr><td class="q">{{ f.name }}@if (f.keys) { <br /><kbd>{{ f.keys }}</kbd> }</td><td>{{ f.text }}</td></tr>
                }
              </tbody>
            </table>
            <h4>{{ t.tips }}</h4>
            <ul>@for (x of g.tips; track $index) { <li>{{ x }}</li> }</ul>
          </details>
        }
      </div>
      <h3>{{ tools.filterTitle }}</h3>
      <ul>@for (x of tools.filter; track $index) { <li>{{ x }}</li> }</ul>
      <h3>{{ tools.hotkeysTitle }}</h3>
      <ul>@for (x of tools.hotkeys; track $index) { <li>{{ x }}</li> }</ul>
      <p class="muted">{{ tools.rules }}</p>
    </section>

    <section class="panel" id="trust" style="margin-top: 16px">
      <h2 class="big">{{ t.trust }}</h2>
      @if (ru) {
        <ul>
          <li>История биржи почасовая, отстаёт минимум на час и без книги заявок: она подходит для советов о моменте и обмене, но не для
            перепродажи или маркетмейкинга.</li>
          <li>Прошлых лиг всего несколько. Каждое ожидаемое движение — это <strong>приор</strong>: направление и примерный размер, а не
            целевая цена. <a routerLink="/track-record">«Точность»</a> показывает, насколько широки полосы.</li>
          <li>1.0 бесплатна, с новой аудиторией игроков. Прошлые кривые — отправная точка, а не прогноз.</li>
          <li>Цены уникальных предметов — запрашиваемые цены из объявлений, а не сделки. Рассчитывайте продать чуть дешевле.</li>
          <li>Распределяйте капитал: не больше пятой части в один предмет. Когда ничто не проходит порог, ответ — держать {{ one }}.</li>
        </ul>
      } @else {
        <ul>
          <li>Exchange history is hourly and at least an hour old, with no order book: it supports timing and conversion advice, not
            flipping or market making.</li>
          <li>There are only a handful of past leagues. Every expected move is a <strong>prior</strong>: direction and rough size, not a
            price target. The <a routerLink="/track-record">Track record</a> shows how wide the bands are.</li>
          <li>1.0 is free-to-play with a new player base. Past curves are a starting point, not a forecast.</li>
          <li>Unique prices are asking prices from listings, not sales. Expect to sell a little under them.</li>
          <li>Spread your wealth: at most a fifth in any one item. When nothing clears the bar, keeping {{ many }} is the answer.</li>
        </ul>
      }
    </section>

    <section class="panel" id="glossary">
      <div class="panel-head">
        <h2 class="big" style="margin: 0">{{ t.glossary }}</h2>
        <label class="muted">{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
        <span class="muted mono">{{ t.termCount(terms().length) }}</span>
      </div>
      <div class="gl">
        @for (x of terms(); track x.key) {
          <div><b>{{ x.t.term }}</b>: {{ x.t.what }}@if (x.t.use) { <span class="use"> {{ x.t.use }}</span> }</div>
        } @empty { <div class="muted">{{ t.noMatch }}</div> }
      </div>
    </section>
  `,
})
export class HelpPage {
  private readonly tours = inject(TourService);
  protected readonly t = T;
  protected readonly ru = RU;
  protected readonly one = withUnit('{U1}');
  protected readonly many = withUnit('{Us}');
  protected readonly groups = GROUPS;
  protected readonly questions = QUESTIONS;
  protected readonly decisions = DECISIONS;
  protected readonly features = FEATURES;
  protected readonly tools = TOOLS;
  protected readonly q = signal('');
  private readonly all = glossaryList();
  protected readonly terms = computed(() => {
    const t = searchTerms(this.q());
    return this.all.filter((x) => matchesAll(t, x.t.term, x.t.what, x.t.use));
  });

  protected byGroup(g: string): PageHelp[] { return PAGES.filter((p) => p.group === g); }
  protected rank(p: PageHelp): number { return PAGES.indexOf(p) + 1; }
  protected page(key: string): PageHelp | null { return PAGES.find((p) => p.key === key) ?? null; }
  /** The item page has no list route: send readers to the Market screener, where every name opens one. */
  protected link(p: PageHelp): string { return p.key === 'item' ? '/market' : p.route; }
  protected tour(p: PageHelp): void { void this.tours.startOn(p.route, T.tourOf(p.title), p.steps); }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
}
