import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { CompareDto, LookupDossierDto } from '../api/types';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { ViewService } from '../core/view.service';
import { LeagueService } from '../core/league.service';
import { dict } from '../core/i18n';
import { ChartComponent } from '../shared/chart.component';
import { ItemTrackComponent } from '../shared/item-track.component';
import { LeagueOverlayChartComponent } from '../shared/league-overlay-chart.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { LookupSearchComponent } from '../shared/lookup-search.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { SparklineComponent } from '../shared/sparkline.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { compareSpec, confLabel, kindLabel, verdictCls, verdictTerm } from './decide.page';
import { CurveMode, curveLines, curveMarks } from './item.page';
import { dailySpec, uniqueLines } from './uniques.page';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { O, U, YARDSTICK } from '../core/unit';

// Find: one search box. Whatever is found gets everything the other pages know about it, gathered on one page by the API
// (verdict, the reading as a drop, timing, purchasing power, live market, where to hold, patches, variants), plus the charts
// and the track record those pages draw, and links that open each page on this item in a new tab.

const T = dict({
  en: {
    title: 'Find anything',
    tagline: 'Looted something? Type its name or paste it (Ctrl+C in game): sell, hold or keep it, who buys it and when.',
    examples: 'Try', advice: 'advice only: you place every order yourself',
    loading: 'gathering everything…',
    span: 'span', horizon: 'your horizon', sellBar: 'sell bar', expected: 'Expected', worst: 'worst league', power: 'purchasing power',
    conf: (c: string) => `${c} confidence`, sellAround: 'sell around',
    whatToDo: 'What to do with it',
    whatToDoNote: 'Gathered from Decide, Loot, Where to hold, Market, Uniques and the patch notes, over the context bar\'s span and rules: the same numbers those pages show.',
    pasted: 'Read from your paste', rarity: 'rarity', ilvl: 'item level', stack: 'stack', corrupted: 'corrupted', itemClass: 'class',
    open: 'Open in a new tab',
    lItem: 'Item page (charts, quotes)', lUnique: 'Uniques (price history)', lDecide: 'Decide (compare with everything)',
    lHold: 'Where to hold', lPlan: 'Plan ahead', lMarket: 'Market screener', lLoot: 'Loot (price check, filter)',
    lTrack: 'Track record', lBases: 'Decide: non-unique bases', lPoedb: 'poe2db',
    timing: 'When to sell: holding from now until…',
    timingNote: (src: string) => `Past leagues' median move in {Us} from today's phase to each later one (${src}). The highlighted row is where the context bar's span ends: the verdict's horizon. Greyed rows have fewer leagues than the rules need.`,
    holdUntil: 'Hold until', median: 'Median in {U}', range: 'worst..best', leagues: 'Leagues', agree: 'Agree', confidence: 'Confidence',
    noMoves: 'No past-league history to time it.',
    powerTitle: 'By league age: purchasing power against the {U1}',
    priceByPhase: 'Typical price by league phase ({U})', phase: 'Phase', powerIdx: 'purchasing power (100 = first phase)',
    history: 'Price history across leagues', index: 'index vs start (×)', priceDiv: 'price in {U}',
    noHistory: 'No past-league curves for this item.',
    thisLeague: 'This league day by day',
    market: 'Market now', marketFrom: (l: string) => `from ${l}`, preLaunch: 'before launch: another league\'s numbers, context only',
    priceDivK: 'Price ({U})', priceExK: 'Price ({O})', vol24: 'Vol 24h ({U})', hoursTraded: 'Hours traded', stock: 'Stock', rsi: 'RSI 14',
    listings: 'Listed', levelReq: 'Level req.', dropLevel: 'Drop level', spark: '7 days',
    asDrop: 'As a drop (Loot)', lootV: { sell: 'sell to players', keep: 'keep', low: 'low value', vendor: 'vendor' } as Record<string, string>,
    holdTitle: 'Where to hold', vsDiv: 'vs {U1}', best: 'best store for this span',
    variants: 'Variants priced separately', name: 'Item', base: 'Base', price: 'Price', verdict: 'Verdict',
    others: 'Other matches',
    caveat: 'Patch', unversioned: '(unversioned)', mayNotApply: 'Past-league history may not apply.',
    rulesTitle: 'Rules of thumb for non-unique drops',
    related: 'Related items',
    relatedNote: 'What it unlocks or drops, where it comes from, and items used with it (list from Exiled Exchange 2). Prices and verdicts where this app has them.',
    dir: { 'leads-to': 'leads to', 'comes-from': 'comes from', with: 'goes with' } as Record<string, string>,
    rulesNote: 'No documented source prices PoE2 bases or rares; these come from community sources. Check the trade site before listing.',
    appliesTo: 'Applies to', rule: 'Rule',
    footer: 'Medians over past leagues are priors, not forecasts; 1.0 is free-to-play with a new player base. Unique prices are asking prices.',
    act: { sell: 'Sell', vendor: 'Vendor', hold: 'Hold', keep: 'Keep', check: 'Check', use: 'Use' } as Record<string, string>,
    whereK: 'Sells to', whereV: { exchange: 'Currency Exchange', players: 'Players', npc: 'NPC vendor', check: 'unclear', self: 'nobody: run it' } as Record<string, string>,
    yourStack: (n: number) => `your ${n}`,
    timeline: 'Timeline: what it is worth if you hold it', now: 'Now', sellHere: 'sell here', spanEnd: 'your span ends',
    nLeagues: (n: number) => `${n} league${n === 1 ? '' : 's'}`,
    convert: 'Convert into, when you sell', convertKeep: 'If you ever sell it: what held value better',
    currency: 'Currency', heldVsDiv: 'Held vs {U1}', oneGets: 'One buys', yourStackGets: 'Your stack buys', pinned: 'always shown',
    worseThan: (n: string) => `worse than keeping ${n}`,
    costsMore: 'one costs more than you have: needs a bigger stack',
    more: 'All the details: the numbers, charts, market, history, variants',
    numbers: 'The numbers behind it',
  },
  ru: {
    title: 'Найти что угодно',
    tagline: 'Что-то выпало? Введите название или вставьте предмет (Ctrl+C в игре): продать, держать или хранить, кто купит и когда.',
    examples: 'Например', advice: 'только советы: каждый ордер вы размещаете сами',
    loading: 'собираю всё…',
    span: 'период', horizon: 'ваш горизонт', sellBar: 'порог продажи', expected: 'Ожидаемое', worst: 'худшая лига', power: 'покупательная способность',
    conf: (c) => `уверенность: ${c}`, sellAround: 'продать около',
    whatToDo: 'Что с этим делать',
    whatToDoNote: 'Собрано из «Решить», «Добыча», «Где хранить», «Рынок», «Уникальные» и заметок к патчам, за период и по правилам панели контекста: те же числа, что на этих страницах.',
    pasted: 'Прочитано из вставки', rarity: 'редкость', ilvl: 'уровень предмета', stack: 'стопка', corrupted: 'осквернён', itemClass: 'класс',
    open: 'Открыть в новой вкладке',
    lItem: 'Страница предмета (графики, котировки)', lUnique: 'Уникальные (история цен)', lDecide: 'Решить (сравнить со всем)',
    lHold: 'Где хранить', lPlan: 'План', lMarket: 'Скринер рынка', lLoot: 'Добыча (проверка цены, фильтр)',
    lTrack: 'Точность', lBases: 'Решить: неуникальные базы', lPoedb: 'poe2db',
    timing: 'Когда продавать: если держать с текущего момента до…',
    timingNote: (src) => `Медианное движение в {U1} в прошлых лигах от текущей фазы до каждой следующей (${src}). Выделена фаза, где заканчивается период панели контекста: горизонт вердикта. Серые строки — меньше лиг, чем требуют правила.`,
    holdUntil: 'Держать до', median: 'Медиана в {U}', range: 'худшая..лучшая', leagues: 'Лиги', agree: 'Согласны', confidence: 'Уверенность',
    noMoves: 'Нет истории прошлых лиг, чтобы выбрать время.',
    powerTitle: 'По возрасту лиги: покупательная способность против {U1}',
    priceByPhase: 'Типичная цена по фазам лиги ({U})', phase: 'Фаза', powerIdx: 'покупательная способность (100 = первая фаза)',
    history: 'История цены по лигам', index: 'индекс к старту (×)', priceDiv: 'цена в {U}',
    noHistory: 'Нет кривых прошлых лиг для этого предмета.',
    thisLeague: 'Эта лига по дням',
    market: 'Рынок сейчас', marketFrom: (l) => `из ${l}`, preLaunch: 'до старта: цифры другой лиги, только для справки',
    priceDivK: 'Цена ({U})', priceExK: 'Цена ({O})', vol24: 'Объём 24ч ({U})', hoursTraded: 'Часов торгов', stock: 'Запас', rsi: 'RSI 14',
    listings: 'Предложений', levelReq: 'Треб. уровень', dropLevel: 'Уровень дропа', spark: '7 дней',
    asDrop: 'Как дроп («Добыча»)', lootV: { sell: 'продать игрокам', keep: 'оставить', low: 'дёшево', vendor: 'торговцу' },
    holdTitle: 'Где хранить', vsDiv: 'против {U1}', best: 'лучшее хранилище на этот период',
    variants: 'Варианты с отдельной ценой', name: 'Предмет', base: 'База', price: 'Цена', verdict: 'Вердикт',
    others: 'Другие совпадения',
    caveat: 'Патч', unversioned: '(без версии)', mayNotApply: 'История прошлых лиг может быть неприменима.',
    rulesTitle: 'Эмпирические правила для неуникальных дропов',
    related: 'Связанные предметы',
    relatedNote: 'Что он открывает или из чего выпадает, откуда берётся и с чем используется (список из Exiled Exchange 2). Цены и вердикты — там, где они есть в этом приложении.',
    dir: { 'leads-to': 'ведёт к', 'comes-from': 'берётся из', with: 'вместе с' } as Record<string, string>,
    rulesNote: 'Ни один документированный источник не даёт цены баз и редких предметов PoE2; правила из источников сообщества. Перед выставлением проверьте сайт торговли.',
    appliesTo: 'Относится к', rule: 'Правило',
    footer: 'Медианы по прошлым лигам — приоры, а не прогнозы; 1.0 бесплатна, и игроков будет много новых. Цены уникальных — запрашиваемые.',
    act: { sell: 'Продать', vendor: 'Торговцу', hold: 'Держать', keep: 'Хранить', check: 'Проверить', use: 'Использовать' },
    whereK: 'Кому продать', whereV: { exchange: 'Биржа валют', players: 'Игрокам', npc: 'Торговцу (NPC)', check: 'неясно', self: 'никому: пройдите сами' },
    yourStack: (n) => `ваши ${n}`,
    timeline: 'Шкала: сколько он будет стоить, если держать', now: 'Сейчас', sellHere: 'продать здесь', spanEnd: 'конец вашего периода',
    nLeagues: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'лига' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'лиги' : 'лиг'}`,
    convert: 'Во что обменять при продаже', convertKeep: 'Если всё же продавать: что лучше сохраняло стоимость',
    currency: 'Валюта', heldVsDiv: 'Против {U1}', oneGets: 'Одна штука купит', yourStackGets: 'Ваша стопка купит', pinned: 'показан всегда',
    worseThan: (n) => `хуже, чем держать ${n}`,
    costsMore: 'одна штука дороже того, что у вас есть: нужна стопка побольше',
    more: 'Все подробности: числа, графики, рынок, история, варианты',
    numbers: 'Числа, на которых это основано',
  },
});

/** Example searches on the empty page. */
const EXAMPLES = ['Divine Orb', 'Chaos Orb', 'Exalted Orb', 'Astramentis'];

interface PageLink { label: string; path: string; query?: Record<string, string> }

/** The pages that know more about this item, each opened on it. */
export function findLinks(d: LookupDossierDto): PageLink[] {
  const r = d.row;
  const out: PageLink[] = [];
  if (r.kind === 'currency' && r.itemId !== null && r.itemId !== undefined) out.push({ label: T.lItem, path: `/item/${r.itemId}` });
  if (r.kind === 'unique') {
    const key = d.unique?.key ?? r.uniqueKey;
    out.push({ label: T.lUnique, path: '/uniques', query: key ? { u: key, q: r.name } : { q: r.name } });
  }
  if (r.kind === 'base' || r.kind === 'other') out.push({ label: T.lBases, path: '/decide', query: { kind: 'base', q: r.baseType ?? r.name } });
  else out.push({ label: T.lDecide, path: '/decide', query: { q: r.name } });
  if (r.kind === 'currency') {
    out.push({ label: T.lHold, path: '/hold' }, { label: T.lPlan, path: '/plan' }, { label: T.lMarket, path: '/market' });
  }
  out.push({ label: T.lLoot, path: '/loot' });
  if (r.kind === 'currency' || r.kind === 'unique') out.push({ label: T.lTrack, path: '/track-record' });
  return out;
}

/** Per-phase table rows from the comparison: typical price and purchasing power of the item and of the Divine. */
export function phaseRows(c: CompareDto | null | undefined, key: string): { phase: string; price: number | null; power: number | null; divPower: number | null; n: number }[] {
  if (!c) return [];
  const s = c.series.find((x) => x.key === key);
  if (!s) return [];
  return c.phases.map((phase, i) => ({ phase, price: s.priceDiv[i] ?? null, power: s.power[i] ?? null, divPower: c.divPower[i] ?? null, n: s.leagues[i] ?? 0 }));
}

@Component({
  selector: 'app-find-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, ChartComponent, ItemTrackComponent, LeagueOverlayChartComponent, LoadStateComponent, LookupSearchComponent, PoedbLinkComponent,
    SparklineComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .hero { max-width: 760px; margin: 14vh auto 0; text-align: center; }
    .hero h1 { font-size: 1.75rem; margin: 0 0 8px; }
    .hero p { color: var(--muted); margin: 0 0 18px; }
    .hero .ex { margin-top: 14px; font-size: .8125rem; color: var(--muted); }
    .hero .ex a { margin: 0 6px; }
    .top { max-width: 900px; margin: 0 auto 12px; }
    .head { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; }
    .head img { width: 56px; height: 56px; object-fit: contain; }
    .head h1 { margin: 0; }
    .head .sub { color: var(--muted); }
    .nums { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 8px; align-items: baseline; }
    .nums .k { color: var(--muted); margin-right: 6px; }
    .nums .big { font-size: 1.25rem; font-weight: 600; }
    .v { font: .8125rem var(--mono); padding: 2px 10px; border-radius: 10px; border: 1px solid var(--border); white-space: nowrap; color: var(--muted); }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.sm { font-size: .6875rem; padding: 0 6px; }
    .reason { font-size: 1rem; line-height: 1.5; color: var(--heading); margin: 10px 0 0; }
    ul.points { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
    ul.points li { padding: 6px 10px; border: 1px solid var(--border); border-left: 3px solid var(--muted); border-radius: 3px; background: var(--panel-2); line-height: 1.45; }
    ul.points li.good { border-left-color: var(--up); }
    ul.points li.bad { border-left-color: var(--down); }
    ul.points li.warn { border-left-color: var(--warn); }
    ul.points .topic { font: .625rem var(--mono); text-transform: uppercase; color: var(--muted); margin-right: 8px; }
    .links { display: flex; flex-wrap: wrap; gap: 6px 14px; }
    .links a::after { content: ' ↗'; color: var(--muted); }
    tr.target td { background: var(--row-selected); font-weight: 600; }
    tr.weak td { opacity: .5; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chips a { font: .75rem var(--mono); border: 1px solid var(--border); border-radius: 10px; padding: 2px 8px; }
    .seg-row { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
    .facts { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: .8125rem; }
    .facts .k { color: var(--muted); margin-right: 5px; }
    .head .price { margin-left: auto; }
    .head .big { font-size: 1.25rem; font-weight: 600; }
    .do { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 14px; padding: 12px 14px; border-radius: 6px;
      border: 1px solid var(--border); border-left: 6px solid var(--muted); background: var(--panel-2); }
    .do .act { font: 600 .75rem var(--mono); text-transform: uppercase; letter-spacing: .06em; padding: 3px 10px; border-radius: 10px; border: 1px solid currentColor; }
    .do .headline { font-size: 1.375rem; color: var(--heading); }
    .do.sell, .do.vendor { border-left-color: var(--down); } .do.sell .act, .do.vendor .act { color: var(--down); }
    .do.hold { border-left-color: var(--accent); } .do.hold .act { color: var(--accent); }
    .do.keep { border-left-color: var(--up); } .do.keep .act { color: var(--up); }
    .do.check { border-left-color: var(--warn); } .do.check .act { color: var(--warn); }
    .do.use { border-left-color: var(--ex); } .do.use .act { color: var(--ex); }
    .where { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: baseline; margin-top: 4px; }
    .where .wk { color: var(--muted); }
    .wb { font: 600 .8125rem var(--mono); padding: 1px 8px; border-radius: 8px; border: 1px solid var(--border); }
    .wb.exchange, .wb.players { color: var(--up); border-color: var(--up); }
    .wb.npc { color: var(--down); border-color: var(--down); }
    .wb.check { color: var(--warn); border-color: var(--warn); }
    .warn-list { margin-top: 10px; }
    .steps { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
    .step { flex: 1 0 110px; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 4px; background: var(--panel-2); }
    .step .lbl { font-size: .75rem; color: var(--muted); }
    .step .p { font-size: 1rem; font-weight: 600; }
    .step .rng, .step .n { font-size: .6875rem; }
    .step.now { border-style: dashed; }
    .step.sell { border: 2px solid var(--accent); background: var(--row-selected); }
    .step.weak { opacity: .55; }
    .step .tag { font: .625rem var(--mono); text-transform: uppercase; color: var(--muted); }
    .step .sellTag { color: var(--accent); font-weight: 700; }
    tr.worse td { opacity: .55; }
    img.ico { width: 18px; height: 18px; object-fit: contain; vertical-align: middle; margin-right: 6px; }
    details.more { margin-top: 12px; }
    details.more > summary { cursor: pointer; padding: 10px 12px; border: 1px solid var(--border); border-radius: 4px; background: var(--panel-2); color: var(--accent); margin-bottom: 12px; }
  `,
  template: `
    @if (!asked()) {
      <div class="hero">
        <h1>{{ t.title }}</h1>
        <p>{{ t.tagline }}</p>
        <app-lookup-search [big]="true" data-help="find.search" />
        <div class="ex">{{ t.examples }}:
          @for (e of examples; track e) { <a routerLink="/find" [queryParams]="withView({ q: e })">{{ e }}</a> }
        </div>
      </div>
    } @else {
      <div class="top"><app-lookup-search [big]="true" data-help="find.search" /></div>

      <app-load-state [res]="lookup" [empty]="!dto()?.dossier" [emptyText]="dto()?.message ?? t.loading"><ng-template>
        @let x = dto()!.dossier!;
        @let r = x.row;
        @let a = x.answer;
        <app-page-help key="find" />

        <section class="panel answer" data-help="find.head">
          <div class="head">
            @if (r.icon) { <app-poedb-link [name]="r.name"><img [src]="r.icon" alt="" /></app-poedb-link> }
            <div>
              <h1>{{ r.name }}<app-poedb-link [name]="r.name" /></h1>
              <span class="sub">{{ kindLabel(r.kind) }} · {{ r.baseType && r.baseType !== r.name ? r.baseType + ' · ' : '' }}{{ r.group }}</span>
            </div>
            @if (r.priceDiv !== null && r.priceDiv !== undefined) {
              <span class="price"><span class="mono big" [appPrice]="r.priceDiv">{{ r.priceDiv | price }} {{ u }}</span><span class="muted mono"> ≈ {{ r.priceEx | price }} {{ o }}</span>
                @if (x.stackValueDiv) { <span class="muted"> · {{ t.yourStack(x.stackSize ?? 0) }} ≈ {{ x.stackValueDiv | price }} {{ u }}</span> }</span>
            }
            @if (lookup.isLoading()) { <span class="muted">{{ t.loading }}</span> }
          </div>
          <div [class]="'do ' + a.action" data-help="find.answer">
            <span class="act">{{ t.act[a.action] ?? a.action }}</span>
            <strong class="headline">{{ a.headline }}</strong>
          </div>
          <p class="reason">{{ a.why }}</p>
          <div [class]="'where ' + a.where" data-help="find.where">
            <span class="wk">{{ t.whereK }}</span><span [class]="'wb ' + a.where">{{ t.whereV[a.where] ?? a.where }}</span>
            <span>{{ a.whereText }}</span>
          </div>
          @if (warnings().length) {
            <ul class="points warn-list">@for (p of warnings(); track $index) { <li [class]="p.tone">{{ p.text }}</li> }</ul>
          }
          @for (c of x.caveats; track c.id) {
            <div class="caveat-banner" role="note">
              <strong>{{ t.caveat }} {{ c.patch ?? t.unversioned }}:</strong> {{ c.note }}
              @if (c.url) { <a [href]="c.url" target="_blank" rel="noopener">{{ c.source ?? c.url }}</a> }
              @if (!c.historyApplies) { <strong> {{ t.mayNotApply }}</strong> }
            </div>
          }
          <div class="facts muted" style="margin-top: 8px">
            <span><span class="k" appTerm="phase">{{ t.span }}</span>{{ x.span }}</span>
            @if (x.horizon) { <span><span class="k" appTerm="horizon">{{ t.horizon }}</span>{{ x.horizon }}</span> }
            <span><span class="k" appTerm="sellBar">{{ t.sellBar }}</span>{{ x.minSellDiv | price }} {{ u }}</span>
            <span class="label-tag">{{ t.advice }}</span>
          </div>
        </section>

        @if (a.timeline.length > 1) {
          <section class="panel" data-help="find.timeline">
            <h2>{{ t.timeline }}</h2>
            <div class="steps">
              @for (s of a.timeline; track s.phase) {
                <div class="step" [class.now]="s.now" [class.sell]="s.sell" [class.weak]="!s.usable">
                  <span class="lbl">{{ s.now ? t.now : s.label }}</span>
                  @if (s.priceDiv !== null && s.priceDiv !== undefined) {
                    <span class="mono p" [appPrice]="s.priceDiv">{{ s.priceDiv | price }} {{ u }}</span>
                    @if (!s.now && s.loDiv !== null && s.loDiv !== undefined) { <span class="mono muted rng" [appPrice]="s.loDiv">{{ s.loDiv | price }}..{{ s.hiDiv | price }}</span> }
                  }
                  @if (!s.now && s.move !== null && s.move !== undefined) { <span class="mono" [class]="sign(s.move)">{{ s.move | pct: 0 }}</span> }
                  @if (s.sell) { <span class="tag sellTag">{{ t.sellHere }}</span> }
                  @if (s.target) { <span class="tag">{{ t.spanEnd }}</span> }
                  @if (!s.now && s.n) { <span class="muted n">{{ t.nLeagues(s.n) }}</span> }
                </div>
              }
            </div>
            @if (a.timelineNote) { <p class="muted">{{ a.timelineNote }}</p> }
          </section>
        }

        @if (r.kind === 'currency' && (a.convert.length || a.convertNote)) {
          <section class="panel" data-help="find.convert">
            <h2>{{ a.action === 'keep' ? t.convertKeep : t.convert }}</h2>
            @if (a.convert.length) {
              <div class="table-wrap">
                <table class="grid">
                  <thead><tr>
                    <th>{{ t.currency }}</th><th class="num" appTerm="expected">{{ t.heldVsDiv }}</th><th class="num" appTerm="worstNet">{{ t.worst }}</th>
                    <th appTerm="confidence">{{ t.confidence }}</th><th class="num">{{ t.price }}</th><th class="num">{{ x.stackValueDiv ? t.yourStackGets : t.oneGets }}</th><th></th>
                  </tr></thead>
                  <tbody>
                    @for (c of a.convert; track c.key) {
                      <tr [class.worse]="!c.better">
                        <td>@if (c.icon) { <img class="ico" [src]="c.icon" alt="" /> }<a routerLink="/find" [queryParams]="withView({ k: c.key })">{{ c.name }}</a></td>
                        <td class="num" [class]="'num ' + sign(c.expected)">{{ c.expected | pct: 0 }}</td>
                        <td class="num" [class]="'num ' + sign(c.worstNet)">{{ c.worstNet | pct: 0 }}</td>
                        <td class="muted">{{ confLabel(c.confidence) }}</td>
                        <td class="num" [appPrice]="c.priceDiv">{{ c.priceDiv | price }}</td>
                        <td class="num" [class.muted]="(c.units ?? 1) < 1" [attr.title]="(c.units ?? 1) < 1 ? t.costsMore : null">{{ c.units | price }}</td>
                        <td>@if (c.best) { <span class="v sm store">{{ t.best }}</span> }@if (c.anchor) { <span class="v sm">{{ t.pinned }}</span> }@if (!c.better) { <span class="muted"> {{ t.worseThan(r.name) }}</span> }</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (a.convertNote) { <p class="muted">{{ a.convertNote }}</p> }
          </section>
        }

        <section class="panel" data-help="find.links">
          <h2>{{ t.open }}</h2>
          <div class="links">
            @for (l of links(); track l.label) {
              <a [routerLink]="l.path" [queryParams]="withView(l.query)" target="_blank" rel="noopener">{{ l.label }}</a>
            }
          </div>
        </section>

        @if (dto()!.matches.length) {
          <section class="panel">
            <h2>{{ t.others }}</h2>
            <div class="chips">
              @for (m of dto()!.matches; track m.key) {
                <a routerLink="/find" [queryParams]="withView({ k: m.key })">{{ m.name }}@if (m.kind === 'unique' && m.baseType) { <span class="muted"> · {{ m.baseType }}</span> }@if (m.itemLevel) { <span class="muted"> · ilvl {{ m.itemLevel }}+</span> }</a>
              }
            </div>
          </section>
        }

        <details class="more" data-help="find.more">
          <summary>{{ t.more }}</summary>

        <section class="panel">
          <h2>{{ t.numbers }}</h2>
          <div class="nums">
            <span><span class="k" appTerm="verdict">{{ t.verdict }}</span><span [class]="'v ' + verdictCls(r.decision)" [appTerm]="verdictTerm(r.decision)">{{ r.label }}</span></span>
            @if (r.expected !== null && r.expected !== undefined) {
              <span><span class="k" appTerm="expected">{{ t.expected }}</span><strong class="mono" [class]="sign(r.expected)">{{ r.expected | pct: 0 }}</strong>
                @if (r.confidence) { <span class="muted"> · <span appTerm="confidence">{{ t.conf(confLabel(r.confidence)) }}</span></span> }</span>
            }
            @if (r.worstNet !== null && r.worstNet !== undefined) {
              <span><span class="k" appTerm="worstNet">{{ t.worst }}</span><span class="mono" [class]="sign(r.worstNet)">{{ r.worstNet | pct: 0 }}</span></span>
            }
            @if (r.vsBasket !== null && r.vsBasket !== undefined) {
              <span><span class="k" appTerm="purchasingPower">{{ t.power }}</span><span class="mono" [class]="sign(r.vsBasket)">{{ r.vsBasket | pct: 0 }}</span></span>
            }
          </div>
          @if (dto()!.parsed; as p) {
            <div class="facts" style="margin-top: 6px">
              <span class="k">{{ t.pasted }}:</span>
              @if (p.itemClass) { <span><span class="k">{{ t.itemClass }}</span>{{ p.itemClass }}</span> }
              <span><span class="k">{{ t.rarity }}</span>{{ p.rarity }}</span>
              @if (p.itemLevel) { <span><span class="k">{{ t.ilvl }}</span>{{ p.itemLevel }}</span> }
              @if (p.stackSize) { <span><span class="k">{{ t.stack }}</span>{{ p.stackSize }}</span> }
              @if (p.corrupted) { <span class="down">{{ t.corrupted }}</span> }
            </div>
          }
          <h3>{{ t.whatToDo }}</h3>
          <ul class="points">
            @for (p of x.points; track $index) { <li [class]="p.tone">{{ p.text }}</li> }
          </ul>
          <p class="muted">{{ t.whatToDoNote }}</p>
        </section>

        @if (x.moves.length) {
          <section class="panel" data-help="find.timing">
            <h2>{{ t.timing }}</h2>
            <div class="table-wrap">
              <table class="grid">
                <thead><tr>
                  <th appTerm="phase">{{ t.holdUntil }}</th><th class="num" appTerm="range">{{ t.median }}</th><th class="num">{{ t.range }}</th>
                  <th class="num" appTerm="leagues">{{ t.leagues }}</th><th class="num" appTerm="agree">{{ t.agree }}</th>
                  <th class="num" appTerm="expected">{{ t.expected }}</th><th class="num" appTerm="worstNet">{{ t.worst }}</th><th appTerm="confidence">{{ t.confidence }}</th>
                </tr></thead>
                <tbody>
                  @for (m of x.moves; track m.phase) {
                    <tr [class.target]="m.target" [class.weak]="!m.usable">
                      <td>{{ m.label }}</td>
                      <td class="num" [class]="'num ' + sign(m.median)">{{ m.median | pct: 0 }}</td>
                      <td class="num muted">{{ m.lo | pct: 0 }}..{{ m.hi | pct: 0 }}</td>
                      <td class="num">{{ m.n }}</td>
                      <td class="num">{{ m.agree | agree: m.n }}</td>
                      <td class="num" [class]="'num ' + sign(m.expected)">{{ m.expected | pct: 0 }}</td>
                      <td class="num" [class]="'num ' + sign(m.worstNet)">{{ m.worstNet | pct: 0 }}</td>
                      <td class="muted">{{ confLabel(m.confidence) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <p class="muted">{{ t.timingNote(x.movesSource ?? '') }}</p>
          </section>
        }

        @if (x.compare && compareSpecSig(); as spec) {
          <section class="panel" data-help="find.power">
            <h2 appTerm="compare">{{ t.powerTitle }}</h2>
            <app-chart [spec]="spec" [height]="260" />
            <div class="table-wrap">
              <table class="grid">
                <thead><tr><th>{{ t.phase }}</th>
                  @for (p of phases(); track p.phase) { <th class="num">{{ p.phase }}</th> }
                </tr></thead>
                <tbody>
                  <tr><td>{{ t.priceByPhase }}</td>@for (p of phases(); track p.phase) { <td class="num" [title]="p.n + ' ' + t.leagues">{{ p.price | price }}</td> }</tr>
                  <tr><td appTerm="purchasingPower">{{ r.name }}: {{ t.powerIdx }}</td>@for (p of phases(); track p.phase) { <td class="num">{{ p.power | fixed: 0 }}</td> }</tr>
                  <tr class="muted"><td>{{ yardstick }}: {{ t.powerIdx }}</td>@for (p of phases(); track p.phase) { <td class="num">{{ p.divPower | fixed: 0 }}</td> }</tr>
                </tbody>
              </table>
            </div>
            <p class="muted">{{ x.compare.note }}</p>
          </section>
        }

        @if (r.kind === 'currency' && r.itemId) {
          <section class="panel" data-help="find.history">
            <div class="seg-row">
              <h2>{{ t.history }}</h2>
              <div class="seg">
                <button [class.on]="curveMode() === 'index'" (click)="curveMode.set('index')" appTerm="index">{{ t.index }}</button>
                <button [class.on]="curveMode() === 'div'" (click)="curveMode.set('div')">{{ t.priceDiv }}</button>
              </div>
            </div>
            <app-load-state [res]="curves" [empty]="!curveLineList().length" [emptyText]="t.noHistory"><ng-template>
              <app-league-overlay-chart [lines]="curveLineList()" [band]="curveMode() === 'index' ? (curvesDto()?.band ?? []) : []"
                [marks]="curveMarkList()" [format]="curveMode() === 'index' ? 'mult' : 'price'" [height]="340" />
            </ng-template></app-load-state>
          </section>
        }
        @if (r.kind === 'unique' && x.unique) {
          <section class="panel" data-help="find.history">
            <h2>{{ t.history }}</h2>
            <app-load-state [res]="history" [empty]="!uniquePast().length" [emptyText]="t.noHistory"><ng-template>
              <app-league-overlay-chart [lines]="uniquePast()" format="price" [height]="300" />
            </ng-template></app-load-state>
            @if (uniqueDaily(); as spec) { <h3>{{ t.thisLeague }}</h3><app-chart [spec]="spec" [height]="220" /> }
          </section>
        }

        <div class="cols-2">
          @if (x.market || x.unique || x.loot || x.store) {
            <section class="panel" data-help="find.market">
              <h2>{{ t.market }}
                @if (x.marketLeague || x.uniqueLeague) { <span class="muted">{{ t.marketFrom((x.marketLeague ?? x.uniqueLeague)!) }}</span> }</h2>
              @if (x.pending && (x.market || x.unique)) { <p class="muted">{{ t.preLaunch }}</p> }
              @if (x.market; as m) {
                <div class="kv">
                  <div><span class="k">{{ t.priceDivK }}</span><span class="v" [appPrice]="m.row.priceDiv">{{ m.row.priceDiv | price }}</span></div>
                  <div><span class="k">{{ t.priceExK }}</span><span class="v" [appPrice]="m.row.priceEx" priceIn="other">{{ m.row.priceEx | price }}</span></div>
                  <div><span class="k" appTerm="chg">1h</span><span class="v" [class]="sign(m.row.chg1h)">{{ m.row.chg1h | pct }}</span></div>
                  <div><span class="k" appTerm="chg">24h</span><span class="v" [class]="sign(m.row.chg24h)">{{ m.row.chg24h | pct }}</span></div>
                  <div><span class="k" appTerm="chg">7d</span><span class="v" [class]="sign(m.row.chg7d)">{{ m.row.chg7d | pct }}</span></div>
                  <div><span class="k" appTerm="vol24h">{{ t.vol24 }}</span><span class="v">{{ m.row.vol24hDiv | compact }}</span></div>
                  <div><span class="k" appTerm="hoursTraded">{{ t.hoursTraded }}</span><span class="v">{{ m.row.hoursTraded24h }}/24</span></div>
                  <div><span class="k" appTerm="stock">{{ t.stock }}</span><span class="v">{{ m.row.stock | compact }}</span></div>
                  <div><span class="k" appTerm="zScore">{{ t.rsi }}</span><span class="v">{{ m.row.rsi14 | fixed: 0 }}</span></div>
                  <div><span class="k">{{ t.spark }}</span><span class="v"><app-spark [values]="m.row.spark" [width]="120" [height]="24" /></span></div>
                </div>
              }
              @if (x.unique; as u) {
                <div class="kv">
                  <div><span class="k">{{ t.priceDivK }}</span><span class="v" [appPrice]="u.valueDiv">{{ u.valueDiv | price }}</span></div>
                  <div><span class="k">{{ t.priceExK }}</span><span class="v" [appPrice]="u.valueEx" priceIn="other">{{ u.valueEx | price }}</span></div>
                  <div><span class="k" appTerm="listings">{{ t.listings }}</span><span class="v">{{ u.listings | int }}</span></div>
                  <div><span class="k" appTerm="levelReq">{{ t.levelReq }}</span><span class="v">{{ u.levelRequired ?? '—' }}</span></div>
                  <div><span class="k" appTerm="dropLevel">{{ t.dropLevel }}</span><span class="v">{{ u.dropLevel ?? '—' }}</span></div>
                  <div><span class="k" appTerm="chg">24h</span><span class="v" [class]="sign(u.change24h)">{{ u.change24h | pct }}</span></div>
                  <div><span class="k" appTerm="chg">7d</span><span class="v" [class]="sign(u.change7d)">{{ u.change7d | pct }}</span></div>
                  <div><span class="k" appTerm="spark">{{ t.spark }}</span><span class="v"><app-spark [values]="u.spark" [width]="120" [height]="24" /></span></div>
                </div>
              }
              @if (x.loot; as l) {
                <h3 appTerm="lootVerdict">{{ t.asDrop }}: {{ t.lootV[l.verdict] ?? l.verdict }}</h3>
                <p>{{ l.note }}</p>
                <div class="facts">
                  @if (l.dropLevel) { <span><span class="k" appTerm="dropLevel">{{ t.dropLevel }}</span>{{ l.dropLevel }}</span> }
                  @if (l.levelRequired) { <span><span class="k" appTerm="levelReq">{{ t.levelReq }}</span>{{ l.levelRequired }}</span> }
                  @if (l.source) { <span class="muted">{{ l.source }}</span> }
                </div>
              }
              @if (x.store; as s) {
                <h3>{{ t.holdTitle }} @if (s.best) { <span class="v sm store">{{ t.best }}</span> }</h3>
                <div class="facts">
                  <span><span class="k">{{ t.vsDiv }}</span><span [class]="sign(s.vsDiv)">{{ s.vsDiv | pct: 0 }}</span></span>
                  <span><span class="k" appTerm="purchasingPower">{{ t.power }}</span><span [class]="sign(s.vsBasket)">{{ s.vsBasket | pct: 0 }}</span></span>
                  <span><span class="k" appTerm="worstNet">{{ t.worst }}</span><span [class]="sign(s.worstNet)">{{ s.worstNet | pct: 0 }}</span></span>
                  <span><span class="k" appTerm="leagues">{{ t.leagues }}</span>{{ s.n }}</span>
                </div>
              }
            </section>
          }

          @if (trackId() !== null || trackUnique()) {
            <app-item-track data-help="find.track" [itemId]="trackId()" [unique]="trackUnique()" />
          }
        </div>

        @if (x.related.length) {
          <section class="panel" data-help="find.related">
            <h2>{{ t.related }}</h2>
            <p class="muted">{{ t.relatedNote }}</p>
            <table class="grid">
              <thead><tr><th></th><th>{{ t.name }}</th><th>{{ t.base }}</th><th class="num">{{ t.price }}</th><th appTerm="verdict">{{ t.verdict }}</th></tr></thead>
              <tbody>
                @for (r of x.related; track $index) {
                  <tr><td class="muted">{{ t.dir[r.direction] ?? r.direction }}</td>
                    <td>@if (r.key) { <a routerLink="/find" [queryParams]="withView({ k: r.key })">{{ r.name }}</a> } @else { {{ r.name }} }</td>
                    <td class="muted">{{ r.baseType }}</td>
                    <td class="num" [appPrice]="r.priceDiv">{{ r.priceDiv | price }}</td>
                    <td>@if (r.label) { <span [class]="'v sm ' + verdictCls(r.decision ?? '')">{{ r.label }}</span> }</td></tr>
                }
              </tbody>
            </table>
          </section>
        }

        @if (x.variants.length || x.uniqueVariants.length) {
          <section class="panel" data-help="find.variants">
            <h2>{{ t.variants }}</h2>
            <table class="grid">
              <thead><tr><th>{{ t.name }}</th><th>{{ t.base }}</th><th class="num">{{ t.price }}</th><th class="num" appTerm="listings">{{ t.listings }}</th><th appTerm="verdict">{{ t.verdict }}</th></tr></thead>
              <tbody>
                @for (v of x.variants; track v.key) {
                  <tr><td><a routerLink="/find" [queryParams]="withView({ k: v.key })">{{ v.name }}</a></td><td class="muted">{{ variantBase(v.key, v.baseType) }}</td>
                    <td class="num" [appPrice]="v.priceDiv">{{ v.priceDiv | price }}</td><td class="num muted">{{ v.liquidity }}</td><td><span [class]="'v sm ' + verdictCls(v.decision)">{{ v.label }}</span></td></tr>
                }
                @for (u of x.uniqueVariants; track u.key) {
                  <tr><td><a routerLink="/uniques" [queryParams]="withView({ u: u.key })" target="_blank" rel="noopener">{{ u.name }}</a></td><td class="muted">{{ u.baseType }}</td>
                    <td class="num" [appPrice]="u.valueDiv">{{ u.valueDiv | price }}</td><td class="num">{{ u.listings | int }}</td><td></td></tr>
                }
              </tbody>
            </table>
          </section>
        }

        @if (x.rules.length) {
          <section class="panel">
            <h2>{{ t.rulesTitle }}</h2>
            <p class="muted">{{ t.rulesNote }}</p>
            <table class="grid">
              <thead><tr><th>{{ t.appliesTo }}</th><th>{{ t.rule }}</th><th appTerm="verdict">{{ t.verdict }}</th><th appTerm="ruleConfidence">{{ t.confidence }}</th></tr></thead>
              <tbody>
                @for (u of x.rules; track $index) {
                  <tr><td>{{ u.appliesTo }}</td><td>{{ u.rule }}</td><td>{{ u.verdict }}</td>
                    <td class="muted"><a [href]="u.source" target="_blank" rel="noopener">{{ confLabel(u.confidence) }}</a></td></tr>
                }
              </tbody>
            </table>
          </section>
        }

        </details>
        <p class="muted">{{ t.footer }}</p>
      </ng-template></app-load-state>
    }
  `,
})
export class FindPage {
  private readonly api = inject(ApiService);
  private readonly view = inject(ViewService);
  private readonly leagues = inject(LeagueService);
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
  protected readonly yardstick = YARDSTICK;
  protected readonly examples = EXAMPLES;
  protected readonly sign = signClass;
  protected readonly kindLabel = kindLabel;
  protected readonly confLabel = confLabel;
  protected readonly verdictCls = verdictCls;
  protected readonly verdictTerm = verdictTerm;

  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap);
  private readonly key = computed(() => this.params()?.get('k') ?? null);
  private readonly q = computed(() => this.params()?.get('q') ?? null);
  protected readonly asked = computed(() => !!(this.key() || this.q()?.trim()));

  // The context bar's league, span and rules travel with the call: the same verdicts every page shows.
  protected readonly lookup = resource({
    params: () => (this.asked() ? { k: this.key(), q: this.q(), v: this.view.key() } : undefined),
    loader: ({ params: p, abortSignal }) => this.api.lookup(p.k ? { key: p.k } : { q: p.q ?? '' }, abortSignal),
  });
  protected readonly dto = computed(() => (this.lookup.hasValue() ? this.lookup.value() : null));
  private readonly dossier = computed(() => this.dto()?.dossier ?? null);
  /** What to check before acting stays in view; the rest of the reading folds away with the details. Patches have their own banners. */
  protected readonly warnings = computed(() => {
    const d = this.dossier();
    if (!d) return [];
    // The timeline shows timing, the "sells to" line says a base has no price feed, and patches have their own banners.
    const unpriced = d.row.kind === 'base' || d.row.kind === 'other';
    return d.points.filter((p) => (p.tone === 'warn' || p.tone === 'bad') && p.topic !== 'patch' && p.topic !== 'timing' && !(unpriced && p.topic === 'price'));
  });
  protected readonly links = computed(() => (this.dossier() ? findLinks(this.dossier()!) : []));
  protected readonly phases = computed(() => phaseRows(this.dossier()?.compare, this.dossier()?.row.key ?? ''));
  protected readonly compareSpecSig = computed(() => {
    const d = this.dossier();
    return d?.compare ? compareSpec(d.compare, d.divineKey ?? undefined) : null;
  });

  // Price history across leagues: the item page's chart for exchange items, the uniques page's for uniques.
  private readonly hardcore = computed(() => this.view.ctx()?.league?.hardcore ?? false);
  private readonly itemId = computed(() => { const r = this.dossier()?.row; return r?.kind === 'currency' && r.itemId ? r.itemId : null; });
  protected readonly curveMode = signal<CurveMode>('index');
  protected readonly curves = resource({
    params: () => (this.itemId() !== null ? { item: this.itemId()!, hc: this.hardcore() } : undefined),
    loader: ({ params: p, abortSignal }) => this.api.lifecycleCurves(p.item, p.hc, abortSignal),
  });
  protected readonly curvesDto = computed(() => (this.curves.hasValue() ? this.curves.value() : null));
  protected readonly curveLineList = computed(() => curveLines(this.curvesDto(), this.curveMode()));
  protected readonly curveMarkList = computed(() =>
    curveMarks(this.curvesDto()?.leagues.some((l) => l.current) ? this.curvesDto()?.today : null, this.view.ctx()));

  protected readonly history = resource({
    params: () => this.dossier()?.unique?.key ?? undefined,
    loader: ({ params, abortSignal }) => this.api.uniqueHistory(params, abortSignal),
  });
  private readonly historyDto = computed(() => (this.history.hasValue() ? this.history.value() : null));
  protected readonly uniquePast = computed(() => {
    const h = this.historyDto();
    return uniqueLines(h, this.leagues.list().find((l) => l.name === h?.priceLeague)?.start ?? null);
  });
  protected readonly uniqueDaily = computed(() => dailySpec(this.historyDto(), 'all'));

  protected readonly trackId = computed(() => (this.dossier()?.row.key === this.dossier()?.divineKey ? null : this.itemId()));
  protected readonly trackUnique = computed(() => {
    const r = this.dossier()?.row;
    return r?.kind === 'unique' ? { name: r.name, baseType: r.baseType ?? null } : null;
  });

  /** Links keep an explicitly picked league and span. */
  protected withView(extra?: Record<string, string>): Record<string, string | number> {
    return { ...this.view.q(), ...(extra ?? {}) };
  }

  /** A base variant shows its item level; others their base type. */
  protected variantBase(key: string, baseType: string | null | undefined): string {
    const m = /^b:.*\|(\d+)$/.exec(key);
    return m ? `ilvl ${m[1]}+` : baseType ?? '';
  }
}
