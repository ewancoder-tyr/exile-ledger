import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import { ViewService } from '../core/view.service';
import type { DecideRowDto, UniqueHistoryDto, UniqueRowDto } from '../api/types';
import { ClockService } from '../core/clock.service';
import { fmtAsOf, fmtPct, priorTip, signClass } from '../core/format';
import { LeagueService } from '../core/league.service';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { Accessor, SortState } from '../core/sort';
import { COLORS, ChartComponent, ChartSpec, dayTime, tint } from '../shared/chart.component';
import { LeagueOverlayChartComponent, OverlayLine } from '../shared/league-overlay-chart.component';
import { withBand } from '../shared/accuracy';
import { AccuracyBadgeComponent } from '../shared/accuracy-note.component';
import { ItemTrackComponent } from '../shared/item-track.component';
import { FocusNoteComponent } from '../shared/columns';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { SparklineComponent } from '../shared/sparkline.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { VERDICTS } from './decide.page';
import { dict } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { O, U } from '../core/unit';

const T = dict({
  en: {
    range: { all: 'whole league', d30: 'last 30 days', d7: 'last 7 days' },
    askingDiv: 'asking price ({U})',
    copiesListed: 'copies listed',
    col: {
      name: 'Name', baseType: 'Base', category: 'Category', type: 'Type', listings: 'Listed', levelRequired: 'Lvl req', dropLevel: 'Drop lvl',
      change24h: '24h', change7d: '7d', past: 'Expected', pastMedian: 'Past median',
    },
    tip: {
      listings: 'poe.ninja listings: few listings mean an unreliable price',
      dropLevel: 'Item level from which it can drop',
      past: 'The shared headline (the same as Decide shows): past leagues\' median change over the span, from poe2scout asking prices (supplementary), pulled towards 0 when few leagues agree, after the round-trip cost. Hover a cell for the raw median, range and n.',
      pastMedian: 'Raw median change in past leagues over the span (poe2scout asking prices), before costs and before allowing for few leagues.',
    },
    title: 'Uniques',
    pricedFrom: 'priced from poe.ninja listings',
    in: 'in',
    listingTag: 'listing prices — not sold prices',
    empty: 'No unique prices yet.',
    items: 'items',
    of: (n: number) => ` (of ${n})`,
    worth: 'worth ≥ 1 {U}',
    topCategory: 'top category:',
    search: 'Search',
    searchPh: 'name, base or category',
    type: 'Type',
    all: 'all',
    category: 'Category',
    minDiv: 'Min {U}',
    minListedNote: 'Hides rows with fewer listings: their price is a guess.',
    minListed: 'Min listed',
    maxLvlNote: 'Hides uniques you cannot equip yet at this level.',
    maxLvl: 'Max lvl req',
    any: 'any',
    hideSuspect: 'hide suspect',
    corrupted: 'Corrupted',
    include: 'include',
    hide: 'hide',
    only: 'only',
    columns: 'Columns',
    fullAll: ' (Full: all)',
    fullNote: 'Full mode shows every column; these picks apply in Focus mode (context bar).',
    defaults: 'defaults',
    switchHint: 'click another row to switch',
    close: 'close',
    suspectData: 'suspect data',
    value: 'value',
    inEx: 'in {O}',
    listed: 'listed',
    levelReq: 'level req',
    dropLevel: 'drop level',
    ninja7d: 'poe.ninja 7 days (% change)',
    decideSays: 'Decide says',
    expected: 'expected',
    purchasingPower: 'purchasing power',
    sellAround: 'sell around',
    allVerdicts: 'All verdicts →',
    loadingVerdict: 'loading the verdict…',
    noHistory: 'No history stored for this item yet.',
    dayByDay: (l: string) => `${l}, day by day`,
    timeRange: 'Time range',
    lineLabel: 'Line:',
    lineText: 'the typical asking price that day, in {Us}.',
    barsLabel: 'Bars:',
    barsText: 'how many copies were listed for sale that day: more copies, easier to buy or sell. The bottom axis is the league\'s day; blank stretches are days with no data. Source: poe2scout, one point per day (asking prices, not sales). The price at the top left is poe.ninja\'s latest, which it recalculates about once a day.',
    noDaily: (l: string) => `No day-by-day history for ${l} yet. poe.ninja's latest price is at the top left.`,
    pastHead: 'Past leagues (poe2scout asking prices — supplementary)',
    pastHeadTail: ', {U} by league day',
    pastNote: 'Faint lines: past leagues; bold: this league. All poe2scout asking prices, not sales.',
    focusWhy: 'suspect prices (too few listings) and past-league data from fewer leagues than the rules need',
    ninja7dCol: 'poe.ninja 7d',
    noMatch: 'no items match the filters',
    foot: 'Values are poe.ninja listing prices (asking, not sold). "Expected" is a prior from poe2scout asking prices in past leagues (supplementary). Hatched rows have too few listings to trust; check the trade site before pricing.',
    cellTip: (exp: string, conf: string) => `Expected ${exp} (${conf} confidence)\n`,
    conf: (c: string) => c,
  },
  ru: {
    range: { all: 'вся лига', d30: 'последние 30 дней', d7: 'последние 7 дней' },
    askingDiv: 'запрашиваемая цена ({U})',
    copiesListed: 'выставлено копий',
    col: {
      name: 'Название', baseType: 'База', category: 'Категория', type: 'Тип', listings: 'Выставлено', levelRequired: 'Треб. ур.', dropLevel: 'Ур. дропа',
      change24h: '24ч', change7d: '7д', past: 'Ожидаемое', pastMedian: 'Прошлая медиана',
    },
    tip: {
      listings: 'Предложения на poe.ninja: при малом их числе цена ненадёжна',
      dropLevel: 'Уровень предмета, с которого он может выпасть',
      past: 'Общий главный показатель (тот же, что на странице «Решить»): медианное изменение за период в прошлых лигах по запрашиваемым ценам poe2scout (дополнительно), сдвинутое к 0, когда согласны немногие лиги, после стоимости покупки и продажи. Наведите на ячейку, чтобы увидеть сырую медиану, диапазон и n.',
      pastMedian: 'Сырое медианное изменение в прошлых лигах за период (запрашиваемые цены poe2scout), до издержек и без поправки на малое число лиг.',
    },
    title: 'Уникальные',
    pricedFrom: 'цены по предложениям poe.ninja',
    in: 'в лиге',
    listingTag: 'цены предложений — не цены продаж',
    empty: 'Цен уникальных предметов пока нет.',
    items: 'предметов',
    of: (n) => ` (из ${n})`,
    worth: 'стоят ≥ 1 {U}',
    topCategory: 'главная категория:',
    search: 'Поиск',
    searchPh: 'название, база или категория',
    type: 'Тип',
    all: 'все',
    category: 'Категория',
    minDiv: 'Мин. {U}',
    minListedNote: 'Скрывает строки с меньшим числом предложений: их цена — догадка.',
    minListed: 'Мин. выставлено',
    maxLvlNote: 'Скрывает уникальные предметы, которые на этом уровне ещё нельзя надеть.',
    maxLvl: 'Макс. треб. ур.',
    any: 'любой',
    hideSuspect: 'скрыть подозрительные',
    corrupted: 'Осквернённые',
    include: 'включить',
    hide: 'скрыть',
    only: 'только они',
    columns: 'Столбцы',
    fullAll: ' (все данные: все)',
    fullNote: 'Режим «Все данные» показывает все столбцы; этот выбор действует в режиме «Фокус» (панель контекста).',
    defaults: 'по умолчанию',
    switchHint: 'щёлкните другую строку, чтобы переключиться',
    close: 'закрыть',
    suspectData: 'подозрительные данные',
    value: 'цена',
    inEx: 'в {O}',
    listed: 'выставлено',
    levelReq: 'треб. уровень',
    dropLevel: 'уровень дропа',
    ninja7d: 'poe.ninja за 7 дней (% изменения)',
    decideSays: 'Вердикт «Решить»',
    expected: 'ожидаемое',
    purchasingPower: 'покупательная способность',
    sellAround: 'продавать около',
    allVerdicts: 'Все вердикты →',
    loadingVerdict: 'загружаем вердикт…',
    noHistory: 'Для этого предмета пока нет сохранённой истории.',
    dayByDay: (l) => `${l}, по дням`,
    timeRange: 'Период времени',
    lineLabel: 'Линия:',
    lineText: 'типичная запрашиваемая цена за день, в {U1}.',
    barsLabel: 'Столбики:',
    barsText: 'сколько копий было выставлено на продажу в этот день: чем больше, тем проще купить или продать. Нижняя ось — день лиги; пустые участки — дни без данных. Источник: poe2scout, одна точка в день (запрашиваемые цены, не продажи). Цена слева вверху — последняя от poe.ninja, он пересчитывает её примерно раз в день.',
    noDaily: (l) => `Истории по дням для ${l} пока нет. Последняя цена poe.ninja — слева вверху.`,
    pastHead: 'Прошлые лиги (запрашиваемые цены poe2scout — дополнительно)',
    pastHeadTail: ', {U} по дням лиги',
    pastNote: 'Бледные линии: прошлые лиги; жирная: эта лига. Везде запрашиваемые цены poe2scout, а не продажи.',
    focusWhy: 'подозрительные цены (слишком мало предложений) и данные прошлых лиг из меньшего числа лиг, чем требуют правила',
    ninja7dCol: 'poe.ninja 7д',
    noMatch: 'нет предметов под эти фильтры',
    foot: 'Цены — цены предложений poe.ninja (запрашиваемые, не продажи). «Ожидаемое» — приор по запрашиваемым ценам poe2scout в прошлых лигах (дополнительно). У заштрихованных строк слишком мало предложений, чтобы им верить; перед выставлением проверьте сайт торговли.',
    cellTip: (exp, conf) => `Ожидаемое ${exp} (уверенность: ${conf})\n`,
    conf: (c) => ({ high: 'высокая', medium: 'средняя', low: 'низкая' } as Record<string, string>)[c] ?? c,
  },
});

// ---- Pure display helpers (exported for tests) ----

export type Col = 'name' | 'baseType' | 'category' | 'type' | 'valueDiv' | 'valueEx' | 'listings' | 'levelRequired' | 'dropLevel'
  | 'change24h' | 'change7d' | 'past' | 'pastMedian';
export type Corrupted = 'all' | 'hide' | 'only';

export interface UniqueFilters {
  q: string; type: string; category: string; minDiv: number; minListings: number; maxLevel: number | null;
  hideSuspect: boolean; corrupted: Corrupted;
}

export const isCorrupted = (r: Pick<UniqueRowDto, 'key' | 'name'>): boolean =>
  r.key.includes('|corrupted') || r.name.includes(' (corrupted)');

/** poe.ninja categories arrive as "[Mace|Two Hand Mace]": show the most specific part, "Two Hand Mace". */
export function categoryLabel(c: string | null | undefined): string {
  if (!c) return '—';
  const parts = c.replace(/^\[|\]$/g, '').split('|');
  return parts[parts.length - 1] || c;
}

/** Past leagues (faint) and this league (bold) by league day, in Div: poe2scout's daily curve, or our snapshots when
 *  poe2scout has none and the price league's start is known. */
export function uniqueLines(h: UniqueHistoryDto | null, leagueStart: number | null): OverlayLine[] {
  const out: OverlayLine[] = (h?.past ?? []).map((l) => ({ name: l.league, points: l.points.map((p) => ({ day: p.day, value: p.valueDiv })) }));
  if (h?.current?.points.length && out.length) {
    out.push({ name: h.priceLeague, current: true, points: h.current.points.map((p) => ({ day: p.day, value: p.valueDiv })) });
  } else if (h && out.length && leagueStart !== null && h.points.length) {
    out.push({ name: h.priceLeague, current: true, points: h.points.map((p) => ({ day: (p.t - leagueStart) / 86400, value: p.valueDiv })) });
  }
  return out;
}

export type HistoryRange = 'all' | 30 | 7;
export const HISTORY_RANGES: readonly { key: HistoryRange; label: string }[] = [
  { key: 'all', label: T.range.all }, { key: 30, label: T.range.d30 }, { key: 7, label: T.range.d7 },
];

/** This league day by day (poe2scout): asking price on top, copies listed below. Null when poe2scout has no days. */
export function dailySpec(h: UniqueHistoryDto | null, range: HistoryRange): ChartSpec | null {
  const all = h?.current?.points ?? [];
  if (!all.length) return null;
  const last = all[all.length - 1].day;
  const shown = range === 'all' ? all : all.filter((p) => p.day > last - range);
  // One slot per league day, empty where poe2scout has no data, so gaps keep their width.
  const byDay = new Map(shown.map((p) => [Math.floor(p.day), p]));
  const first = Math.floor(shown[0].day);
  const pts = Array.from({ length: Math.floor(last) - first + 1 }, (_, i) =>
    byDay.get(first + i) ?? { day: first + i + 0.5, valueDiv: NaN, valueEx: NaN, listings: NaN });
  return {
    mode: 'day',
    paneStretch: [3, 1],
    series: [
      { kind: 'line', title: T.askingDiv, color: COLORS.div, width: 2, gaps: true, data: pts.map((p) => ({ time: dayTime(p.day), value: p.valueDiv })) },
      { kind: 'histogram', title: T.copiesListed, color: tint(COLORS.ex, 0.45), pane: 1, format: 'compact', gaps: true,
        data: pts.map((p) => ({ time: dayTime(p.day), value: p.listings })) },
    ],
  };
}

/** "UniqueArmours" -> "Armours"; other types unchanged. */
export const typeLabel = (t: string): string => (/^Unique[A-Z]/.test(t) ? t.slice(6) : t);

export function filterUniques(rows: readonly UniqueRowDto[], f: UniqueFilters): UniqueRowDto[] {
  const terms = searchTerms(f.q);
  return rows.filter((r) =>
    matchesAll(terms, r.name, r.baseType, categoryLabel(r.category))
    && (!f.type || r.type === f.type)
    && (!f.category || r.category === f.category)
    && r.valueDiv >= f.minDiv
    && (f.minListings <= 0 || (r.listings ?? 0) >= f.minListings)
    && (f.maxLevel === null || (r.levelRequired ?? 0) <= f.maxLevel)
    && (!f.hideSuspect || !r.suspect)
    && (f.corrupted === 'all' || (f.corrupted === 'only') === isCorrupted(r)));
}

/** Chips above the table: item count, count worth at least 1 Div, most common category. */
export function summarize(rows: readonly UniqueRowDto[]): { count: number; worthDiv: number; topCategory: string | null; topCount: number } {
  const byCat = new Map<string, number>();
  let worthDiv = 0;
  for (const r of rows) {
    if (r.valueDiv >= 1) worthDiv++;
    const c = categoryLabel(r.category);
    byCat.set(c, (byCat.get(c) ?? 0) + 1);
  }
  let topCategory: string | null = null, topCount = 0;
  for (const [c, n] of byCat) if (n > topCount) { topCategory = c; topCount = n; }
  return { count: rows.length, worthDiv, topCategory, topCount };
}

export const COLS_KEY = 'exile-ledger.uniques.columns';

/** Visible optional columns from storage; falls back to the defaults on anything unreadable. */
export function loadColumns(storage: Pick<Storage, 'getItem'> | null, all: readonly Col[], defaults: readonly Col[]): Set<Col> {
  try {
    const raw = storage?.getItem(COLS_KEY);
    if (raw) {
      const v = JSON.parse(raw) as unknown;
      if (Array.isArray(v)) return new Set(v.filter((c): c is Col => all.includes(c as Col)));
    }
  } catch { /* fall through */ }
  return new Set(defaults);
}

const ACCESSORS: Record<Col, Accessor<UniqueRowDto>> = {
  name: (r) => r.name, baseType: (r) => r.baseType, category: (r) => categoryLabel(r.category), type: (r) => r.type,
  valueDiv: (r) => r.valueDiv, valueEx: (r) => r.valueEx, listings: (r) => r.listings, levelRequired: (r) => r.levelRequired,
  dropLevel: (r) => r.dropLevel, change24h: (r) => r.change24h, change7d: (r) => r.change7d, past: (r) => r.past?.expected,
  pastMedian: (r) => r.past?.median,
};

interface Header { key: Col; label: string; num?: boolean; tip?: string; term?: string }
const HEADERS: Header[] = [
  { key: 'name', label: T.col.name },
  { key: 'baseType', label: T.col.baseType },
  { key: 'category', label: T.col.category },
  { key: 'type', label: T.col.type },
  { key: 'valueDiv', label: U, term: U.toLowerCase(), num: true },
  { key: 'valueEx', label: O, term: O.toLowerCase(), num: true },
  { key: 'listings', label: T.col.listings, term: 'listings', num: true, tip: T.tip.listings },
  { key: 'levelRequired', label: T.col.levelRequired, term: 'levelReq', num: true },
  { key: 'dropLevel', label: T.col.dropLevel, term: 'dropLevel', num: true, tip: T.tip.dropLevel },
  { key: 'change24h', label: T.col.change24h, term: 'chg', num: true },
  { key: 'change7d', label: T.col.change7d, term: 'chg', num: true },
  { key: 'past', label: T.col.past, term: 'expected', num: true, tip: T.tip.past },
  { key: 'pastMedian', label: T.col.pastMedian, term: 'prior', num: true, tip: T.tip.pastMedian },
];
const OPTIONAL: Col[] = HEADERS.map((h) => h.key).filter((k) => k !== 'name');
const DEFAULT_COLS: Col[] = ['baseType', 'category', 'valueDiv', 'valueEx', 'listings', 'levelRequired', 'change24h', 'change7d', 'past'];

function browserStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

@Component({
  selector: 'app-uniques-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, AccuracyBadgeComponent, ChartComponent, FocusNoteComponent, ItemTrackComponent, LeagueOverlayChartComponent, LoadStateComponent, PageHelpComponent, PoedbLinkComponent, RouterLink, SparklineComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .hist-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; }
    .tabs { display: inline-flex; gap: 6px; }
    .tabs button { font: .75rem var(--mono); padding: 2px 9px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel); color: var(--text); cursor: pointer; }
    .tabs button.on { border-color: var(--accent); color: var(--accent); }
    .key { display: inline-block; width: 12px; margin: 0 4px 0 2px; vertical-align: middle; }
    .key.line { height: 2px; background: var(--c-div); }
    .key.bar { height: 8px; background: color-mix(in srgb, var(--c-ex) 45%, transparent); margin-left: 8px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .chips .badge { font-size: .75rem; padding: 3px 10px; }
    .icon { width: 22px; height: 22px; object-fit: contain; vertical-align: middle; }
    .icon.lg { width: 56px; height: 56px; }
    tr.suspect td { opacity: .65;
      background-image: repeating-linear-gradient(45deg, transparent 0 6px, var(--hatch) 6px 12px); }
    tr.selected td { background-color: var(--row-selected); }
    .cols { position: relative; }
    .cols summary { cursor: pointer; color: var(--muted); list-style: none; border: 1px solid var(--border); border-radius: 4px; padding: 3px 8px; background: var(--panel-2); }
    .cols .menu { position: absolute; z-index: 5; margin-top: 4px; background: var(--panel-2); border: 1px solid var(--border);
      border-radius: 4px; padding: 6px 10px; display: grid; gap: 3px; min-width: 150px; }
    .cols .menu label { color: var(--text); }
    .verdict { margin-top: 12px; padding: 8px 10px; border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 3px; background: var(--panel-2); }
    .verdict .top { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: baseline; margin-bottom: 4px; }
    .verdict p { margin: 0 0 4px; font-size: .75rem; }
    .v { font: .6875rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.vendor, .v.neutral { color: var(--muted); }
    .detail { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; }
    @media (max-width: 1100px) { .detail { grid-template-columns: 1fr; } }
    .detail .who { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
    td .n { font-size: .625rem; margin-left: 3px; }
    .detail .who .n { font-size: 1rem; font-weight: 600; color: var(--heading); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      @if (dto(); as d) {
        <span class="muted"><span appTerm="poeNinja">{{ t.pricedFrom }}</span> {{ t.in }} <strong appTerm="priceLeague">{{ d.priceLeague }}</strong> · 1 Div = {{ d.exPerDiv | price }} Ex</span>
        <span class="data-age">{{ asOfText() }}</span>
      }
      <span class="label-tag" appTerm="askingPrice">{{ t.listingTag }}</span>
    </div>
    <app-page-help key="uniques" />

    <app-load-state [res]="uniques" [empty]="all().length === 0" [emptyText]="t.empty"><ng-template>
      <div class="chips" data-help="uniques.summary">
        <span class="badge info">{{ summary().count }} {{ t.items }}{{ rows().length !== all().length ? t.of(all().length) : '' }}</span>
        <span class="badge" style="color: var(--accent); border-color: var(--accent-border)">{{ summary().worthDiv }} {{ t.worth }}</span>
        @if (summary().topCategory; as c) { <span class="badge">{{ t.topCategory }} {{ c }} ({{ summary().topCount }})</span> }
      </div>

      <div class="controls" data-help="uniques.filters">
        <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
        <label>{{ t.type }}
          <select (change)="type.set(val($event))">
            <option value="" [selected]="type() === ''">{{ t.all }}</option>
            @for (ty of types(); track ty) { <option [value]="ty" [selected]="type() === ty">{{ typeLabel(ty) }}</option> }
          </select>
        </label>
        <label>{{ t.category }}
          <select (change)="category.set(val($event))">
            <option value="" [selected]="category() === ''">{{ t.all }}</option>
            @for (c of categories(); track c) { <option [value]="c" [selected]="category() === c">{{ categoryLabel(c) }}</option> }
          </select>
        </label>
        <label>{{ t.minDiv }} <input type="number" min="0" step="0.5" [value]="minDiv()" (input)="minDiv.set(num($event) ?? 0)" /></label>
        <label appTerm="listings" [termNote]="t.minListedNote">{{ t.minListed }} <input type="number" min="0" step="1" [value]="minListings()" (input)="minListings.set(num($event) ?? 0)" /></label>
        <label appTerm="levelReq" [termNote]="t.maxLvlNote">{{ t.maxLvl }} <input type="number" min="0" max="100" step="1" [value]="maxLevel() ?? ''" [placeholder]="t.any" (input)="maxLevel.set(num($event))" /></label>
        <label><input type="checkbox" [checked]="hideSuspect()" (change)="hideSuspect.set(checked($event))" /> <span appTerm="suspect">{{ t.hideSuspect }}</span></label>
        <label><span appTerm="corrupted">{{ t.corrupted }}</span>
          <select (change)="corrupted.set($any(val($event)))">
            <option value="all" [selected]="corrupted() === 'all'">{{ t.include }}</option>
            <option value="hide" [selected]="corrupted() === 'hide'">{{ t.hide }}</option>
            <option value="only" [selected]="corrupted() === 'only'">{{ t.only }}</option>
          </select>
        </label>
        <details class="cols">
          <summary appTerm="columnsMenu">{{ t.columns }}{{ view.focus() ? '' : t.fullAll }} ▾</summary>
          <div class="menu">
            @if (!view.focus()) { <p class="muted" style="margin: 0 0 4px; max-width: 240px">{{ t.fullNote }}</p> }
            @for (h of optionalHeaders; track h.key) {
              <label><input type="checkbox" [checked]="visible().has(h.key)" (change)="toggleCol(h.key)" /> {{ h.label }}</label>
            }
            <button (click)="resetCols()">{{ t.defaults }}</button>
          </div>
        </details>
      </div>

      @if (selected(); as s) {
        <section class="panel" data-help="uniques.detail">
          <div class="panel-head">
            <h2>{{ s.name }}<app-poedb-link [name]="s.name" /></h2>
            <span class="muted">{{ t.switchHint }}</span>
            <button (click)="selectedKey.set(null)">{{ t.close }}</button>
          </div>
          <div class="detail">
            <div>
              <div class="who">
                @if (s.icon) { <app-poedb-link [name]="s.name"><img class="icon lg" [src]="s.icon" alt="" /></app-poedb-link> }
                <div>
                  <div class="n">{{ s.name }}</div>
                  <div class="muted">{{ s.baseType ?? '—' }} · {{ categoryLabel(s.category) }} · {{ typeLabel(s.type) }}</div>
                  @if (s.suspect) { <span class="badge warn" [title]="s.suspect">{{ t.suspectData }}: {{ s.suspect }}</span> }
                </div>
              </div>
              <div class="kv">
                <div><span class="k">{{ t.value }}</span><span class="v" [appPrice]="s.valueDiv">{{ s.valueDiv | price }} {{ u }}</span></div>
                <div><span class="k">{{ t.inEx }}</span><span class="v" [appPrice]="s.valueEx" priceIn="other">{{ s.valueEx | price }}</span></div>
                <div><span class="k" appTerm="listings">{{ t.listed }}</span><span class="v">{{ s.listings | int }}</span></div>
                <div><span class="k" appTerm="levelReq">{{ t.levelReq }}</span><span class="v">{{ s.levelRequired ?? '—' }}</span></div>
                <div><span class="k" appTerm="dropLevel">{{ t.dropLevel }}</span><span class="v">{{ s.dropLevel ?? '—' }}</span></div>
                <div><span class="k" appTerm="chg">24h</span><span class="v" [class]="sign(s.change24h)">{{ s.change24h | pct }}</span></div>
                <div><span class="k" appTerm="chg">7d</span><span class="v" [class]="sign(s.change7d)">{{ s.change7d | pct }}</span></div>
              </div>
              <h3 style="margin-top: 12px" appTerm="spark">{{ t.ninja7d }}</h3>
              <app-spark [values]="s.spark" [width]="260" [height]="48" />
              @if (verdictFor(s); as v) {
                <div class="verdict" data-help="uniques.verdict">
                  <div class="top">
                    <span class="muted" appTerm="verdict">{{ t.decideSays }}</span>
                    <span [class]="'v ' + verdictCls(v.decision)">{{ v.label }}</span>
                    @if (v.expected !== null && v.expected !== undefined) {
                      <span><span class="muted" appTerm="expected">{{ t.expected }}</span> <strong class="mono" [class]="sign(v.expected)">{{ v.expected | pct: 0 }}</strong>
                        @if (v.confidence) { <span class="muted"> ({{ t.conf(v.confidence) }})</span> }</span>
                    }
                    @if (v.vsBasket !== null && v.vsBasket !== undefined) {
                      <span><span class="muted" appTerm="purchasingPower">{{ t.purchasingPower }}</span> <span class="mono" [class]="sign(v.vsBasket)">{{ v.vsBasket | pct: 0 }}</span></span>
                    }
                    @if (v.sellAt) { <span><span class="muted" appTerm="sellAround">{{ t.sellAround }}</span> {{ v.sellAt }}</span> }
                  </div>
                  <p>{{ v.reason }}</p>
                  <a routerLink="/decide" [queryParams]="{ q: s.name }">{{ t.allVerdicts }}</a>
                </div>
              } @else if (decide.isLoading()) {
                <p class="muted" style="margin-top: 12px">{{ t.loadingVerdict }}</p>
              }
            </div>
            <div>
              <app-load-state [res]="history" [empty]="!historyDto()" [emptyText]="t.noHistory"><ng-template>
                @if (dailySpecSig(); as spec) {
                  <div class="hist-head" data-help="uniques.history">
                    <h3>{{ t.dayByDay(historyDto()?.priceLeague ?? '') }}</h3>
                    <span class="tabs" role="group" [attr.aria-label]="t.timeRange">
                      @for (r of ranges; track r.key) {
                        <button type="button" [class.on]="range() === r.key" (click)="range.set(r.key)">{{ r.label }}</button>
                      }
                    </span>
                  </div>
                  <app-chart [spec]="spec" [height]="300" />
                  <p class="muted"><span class="key line"></span><strong>{{ t.lineLabel }}</strong> {{ t.lineText }}
                    <span class="key bar"></span><strong>{{ t.barsLabel }}</strong> {{ t.barsText }}</p>
                } @else {
                  <p class="muted">{{ t.noDaily(historyDto()?.priceLeague ?? '') }}</p>
                }
                @if (pastLines().length) {
                  <h3 style="margin-top: 12px" data-help="uniques.past"><span appTerm="poe2scout">{{ t.pastHead }}</span>{{ t.pastHeadTail }}</h3>
                  <app-league-overlay-chart [lines]="pastLines()" [height]="280" />
                  <p class="muted">{{ t.pastNote }}</p>
                }
              </ng-template></app-load-state>
            </div>
          </div>
        </section>
      }

      @if (selected(); as s) {
        <app-item-track data-help="uniques.track" [unique]="{ name: s.name, baseType: s.baseType }" [focus]="s.past ? [{ from: s.past.from, to: s.past.to }] : []" />
      }

      <section class="panel" data-help="uniques.table">
        <app-focus-note [hidden]="focusHidden()" [why]="t.focusWhy" />
        <div class="table-wrap">
          <table class="grid">
            <thead>
              <tr>
                <th></th>
                @for (h of shownHeaders(); track h.key) {
                  <th class="sortable" [class.num]="h.num" [title]="h.key === 'past' ? pastTip() : (h.tip ?? '')" [appTerm]="h.term"
                    [attr.data-help]="h.key === 'past' ? 'uniques.prior' : null" (click)="sort.toggle(h.key, h.num ? 'desc' : 'asc')">
                    {{ h.label }} {{ sort.indicator(h.key) }}@if (h.key === 'past') {<app-accuracy-badge [acc]="dto()?.accuracy" />}
                  </th>
                }
                <th appTerm="spark">{{ t.ninja7dCol }}</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.key) {
                <tr class="clickable" [class.suspect]="!!r.suspect" [class.selected]="r.key === selectedKey()" (click)="selectedKey.set(r.key)">
                  <td>@if (r.icon) { <app-poedb-link [name]="r.name"><img class="icon" [src]="r.icon" alt="" loading="lazy" /></app-poedb-link> }</td>
                  @for (h of shownHeaders(); track h.key) {
                    @switch (h.key) {
                      @case ('name') {
                        <td class="name" [title]="r.name"><app-poedb-link class="end" [name]="r.name" />{{ r.name }}
                          @if (r.suspect) { <span class="badge warn" [title]="r.suspect">{{ t.suspectData }}</span> }</td>
                      }
                      @case ('baseType') { <td class="muted">{{ r.baseType ?? '—' }}</td> }
                      @case ('category') { <td class="muted">{{ categoryLabel(r.category) }}</td> }
                      @case ('type') { <td class="muted">{{ typeLabel(r.type) }}</td> }
                      @case ('valueDiv') { <td class="num" [appPrice]="r.valueDiv">{{ r.valueDiv | price }}</td> }
                      @case ('valueEx') { <td class="num" [appPrice]="r.valueEx" priceIn="other">{{ r.valueEx | price }}</td> }
                      @case ('listings') { <td class="num">{{ r.listings | int }}</td> }
                      @case ('levelRequired') { <td class="num">{{ r.levelRequired ?? '—' }}</td> }
                      @case ('dropLevel') { <td class="num">{{ r.dropLevel ?? '—' }}</td> }
                      @case ('change24h') { <td class="num" [class]="sign(r.change24h)">{{ r.change24h | pct }}</td> }
                      @case ('change7d') { <td class="num" [class]="sign(r.change7d)">{{ r.change7d | pct }}</td> }
                      @case ('past') {
                        <td class="num" [title]="pastCellTip(r)">@if (r.past; as p) {<strong [class]="sign(p.expected)">{{ p.expected | pct: 0 }}</strong><span class="n muted">n{{ p.n }}</span>} @else {<span class="muted">—</span>}</td>
                      }
                      @case ('pastMedian') { <td class="num" [class]="sign(r.past?.median)">{{ r.past?.median | pct: 0 }}</td> }
                    }
                  }
                  <td><app-spark [values]="r.spark" /></td>
                </tr>
              } @empty {
                <tr><td [attr.colspan]="shownHeaders().length + 2" class="muted">{{ t.noMatch }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>
      <p class="muted">{{ t.foot }}</p>
    </ng-template></app-load-state>
  `,
})
export class UniquesPage {
  private readonly api = inject(ApiService);
  private readonly clock = inject(ClockService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
  protected readonly categoryLabel = categoryLabel;
  protected readonly typeLabel = typeLabel;
  protected readonly priorTip = priorTip;
  private readonly leagues = inject(LeagueService);

  protected readonly pastTip = computed(() => withBand(HEADERS.find((h) => h.key === 'past')!.tip!, this.dto()?.accuracy));
  protected pastCellTip(r: UniqueRowDto): string {
    if (!r.past) return priorTip(r.past);
    return withBand(T.cellTip(fmtPct(r.past.expected, 0), T.conf(r.past.confidence)) + priorTip(r.past), this.dto()?.accuracy);
  }

  protected readonly view = inject(ViewService);
  protected readonly uniques = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.uniques(abortSignal) });
  protected readonly dto = computed(() => (this.uniques.hasValue() ? this.uniques.value() : null));
  protected readonly all = computed<UniqueRowDto[]>(() => this.dto()?.items ?? []);
  protected readonly asOfText = computed(() => fmtAsOf(this.dto()?.asOf, this.clock.now()));
  protected readonly types = computed(() => [...new Set(this.all().map((r) => r.type))].sort());
  protected readonly categories = computed(() =>
    [...new Set(this.all().map((r) => r.category).filter((c): c is string => !!c))]
      .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))));

  // ---- filters ----
  protected readonly q = signal(inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('q') ?? '');
  protected readonly type = signal('');
  protected readonly category = signal('');
  protected readonly minDiv = signal(0);
  protected readonly minListings = signal(0);
  protected readonly maxLevel = signal<number | null>(null);
  protected readonly hideSuspect = signal(false);
  protected readonly corrupted = signal<Corrupted>('all');

  private readonly matching = computed(() => filterUniques(this.all(), {
    q: this.q(), type: this.type(), category: this.category(), minDiv: this.minDiv(), minListings: this.minListings(),
    maxLevel: this.maxLevel(), hideSuspect: this.hideSuspect(), corrupted: this.corrupted(),
  }));
  /** Focus mode: no suspect prices, and past-league data only from as many leagues as the rules need (shown as no prior). */
  private readonly filtered = computed(() => {
    const rows = this.matching();
    if (!this.view.focus()) return rows;
    const min = this.view.rules()?.minLeagues ?? 0;
    return rows.filter((r) => !r.suspect).map((r) => (r.past && r.past.n < min ? { ...r, past: null } : r));
  });
  protected readonly focusHidden = computed(() => this.matching().length - this.filtered().length);
  protected readonly sort = new SortState<Col>('valueDiv');
  protected readonly rows = this.sort.apply(this.filtered, ACCESSORS);
  protected readonly summary = computed(() => summarize(this.rows()));

  // ---- columns ----
  protected readonly optionalHeaders = HEADERS.filter((h) => h.key !== 'name');
  protected readonly visible = signal<Set<Col>>(loadColumns(browserStorage(), OPTIONAL, DEFAULT_COLS));
  /** Full mode: every column. Focus: the picks. */
  protected readonly shownHeaders = computed(() => HEADERS.filter((h) => h.key === 'name' || !this.view.focus() || this.visible().has(h.key)));

  protected toggleCol(c: Col): void {
    const next = new Set(this.visible());
    if (next.has(c)) next.delete(c); else next.add(c);
    this.setCols(next);
  }
  protected resetCols(): void { this.setCols(new Set(DEFAULT_COLS)); }
  private setCols(s: Set<Col>): void {
    this.visible.set(s);
    try { browserStorage()?.setItem(COLS_KEY, JSON.stringify([...s])); } catch { /* storage full or blocked */ }
  }

  // ---- detail ----
  /** `?u=<key>` opens that unique, `?q=` prefills the search: links from Decide, Loot and the Help page. */
  private readonly query = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap ?? null;
  protected readonly selectedKey = signal<string | null>(this.query?.get('u') ?? null);
  protected readonly selected = computed(() => this.all().find((r) => r.key === this.selectedKey()) ?? null);
  protected readonly history = resource({
    params: () => this.selectedKey() ?? undefined,
    loader: ({ params, abortSignal }) => this.api.uniqueHistory(params, abortSignal),
  });
  protected readonly historyDto = computed<UniqueHistoryDto | null>(() => (this.history.hasValue() ? this.history.value() : null));
  protected readonly pastLines = computed(() => {
    const h = this.historyDto();
    const start = this.leagues.list().find((l) => l.name === h?.priceLeague)?.start ?? null;
    return uniqueLines(h, start);
  });
  // ---- the Decide verdict for the open unique (fetched on the first selection, again when the context changes) ----
  protected readonly decide = resource({
    params: () => (this.selectedKey() ? this.view.key() : undefined),
    loader: ({ abortSignal }) => this.api.decide(abortSignal),
  });
  protected readonly verdictCls = (d: string) => VERDICTS.find((v) => v.key === d)?.cls ?? 'neutral';
  protected verdictFor(s: UniqueRowDto): DecideRowDto | null {
    return this.decide.hasValue() ? findUniqueVerdict(this.decide.value()?.rows ?? [], s) : null;
  }
  protected readonly ranges = HISTORY_RANGES;
  protected readonly range = signal<HistoryRange>('all');
  protected readonly dailySpecSig = computed(() => dailySpec(this.historyDto(), this.range()));
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected checked(e: Event): boolean { return (e.target as HTMLInputElement).checked; }
  /** Number from an input; null when blank or not a number. */
  protected num(e: Event): number | null {
    const raw = this.val(e).trim();
    const n = Number(raw);
    return raw === '' || !Number.isFinite(n) ? null : n;
  }
}

/** The Decide row for a unique: by poe.ninja key, else by name and base type. */
export function findUniqueVerdict(rows: readonly DecideRowDto[], u: Pick<UniqueRowDto, 'key' | 'name' | 'baseType'>): DecideRowDto | null {
  return rows.find((r) => r.uniqueKey === u.key)
    ?? rows.find((r) => r.kind === 'unique' && r.name === u.name && (r.baseType ?? null) === (u.baseType ?? null)) ?? null;
}
