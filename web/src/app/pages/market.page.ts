import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { ScreenerRowDto } from '../api/types';
import {
  FILTER_FIELDS, FILTER_FIELD_KEYS, FILTER_OPS, FilterChip, FilterField, FilterOp, OP_LABEL, QueryParams, SavedView, VIEW_PARAMS,
  ViewState, applyFilters, chipLabel, parseSavedViews, upsertView, viewFromQuery, viewToQuery,
} from '../core/filters';
import { LeagueService } from '../core/league.service';
import { ViewService } from '../core/view.service';
import { fmtPct, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { Accessor, SortState } from '../core/sort';
import { FocusNoteComponent } from '../shared/columns';
import { DataAgeComponent } from '../shared/data-age.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { SparklineComponent } from '../shared/sparkline.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { IN_CHAOS, IN_EX, O, U } from '../core/unit';

const T = dict({
  en: {
    col: {
      name: 'Item', category: 'Category', vol24hDiv: 'Vol 24h ({U})', hoursTraded24h: 'Hrs traded', stock: 'Stock', stockChg24h: 'Stock 24h',
      confidence: 'Price conf.', dropLevel: 'Drop lvl', priorExpected: 'Expected', priorConf: 'Confidence', priorMedian: 'Median',
      priorAgree: 'Agree', priorRange: 'Prior range', spark: '7d chart', h1: '1h', h24: '24h', d7: '7d',
    },
    tip: {
      hoursTraded24h: 'Hours with trades in the last 24', stock: 'Listed stock', zValue: 'Robust z-score of price against its own recent history',
      rsi14: 'RSI(14) on hourly prices', confidence: 'Price confidence 0–1', dropLevel: 'Item level it starts dropping at',
      priorExpected: 'The shared headline, the same on Decide, Today and Where to hold: past leagues\' median move in {U} over the span, pulled towards 0 when few leagues agree, after the round-trip cost',
      priorConf: 'high: 4+ leagues, 80%+ agree · medium: 3+ leagues, 60%+ agree · low: less',
      priorMedian: 'Raw median return in {U} over past leagues over the span, before costs and before allowing for few leagues',
      priorAgree: 'Past leagues agreeing with the median\'s sign (k/n)', priorRange: 'Worst..best past league, in {U}',
    },
    preset: { liquidMovers: 'Liquid movers', cheap: 'Cheap vs lifecycle', falling: 'Falling into horizon', oversold: 'Oversold, liquid' },
    title: 'Market',
    descriptive: 'descriptive — not a recommendation',
    lifecycle: 'Lifecycle prior',
    span: 'span',
    yourHorizon: 'your horizon',
    priorNote: '· past leagues are priors, not forecasts; unvalidated. Change the span in the context bar above.',
    search: 'Search',
    searchPh: 'item name',
    category: 'Category',
    all: 'all',
    minVolNote: 'Hides items that traded less than this many {Us} in the last 24 hours. In Focus mode the rules\' liquidity line (context bar) applies on top.',
    minVol: 'Min 24h volume ({U})',
    groupBy: 'group by category',
    columns: 'columns',
    full: ', Full',
    fullNote: 'Full mode shows every column; these picks apply in Focus mode (context bar).',
    detail: ' · detail',
    defaults: 'defaults',
    viewsTip: 'Built-in and saved views',
    viewsNone: '— views —',
    builtIn: 'Built-in',
    saved: 'Saved',
    viewName: 'view name',
    save: 'save',
    deleteTip: 'Delete the selected saved view',
    delete: 'delete',
    items: 'items',
    filters: 'Filters (AND):',
    remove: 'remove',
    none: 'none',
    value: 'value',
    add: 'add',
    clear: 'clear',
    sortedBy: 'sorted by |24h|',
    empty: 'No items with recent stats in this league yet.',
    excluded: (n: number) => `${n} league(s) left out for suspect data`,
    shareAgreeing: 'share agreeing: ',
    noMatch: 'no items match the filters',
    foot1: 'Prices are hourly VWAPs from the official Currency Exchange history, at least an hour old. The {U1} Orb\'s {U} price is always 1; see its {O} column.',
    foot2: 'The prior columns are what this item did over the same stretch of past leagues: a prior, not a forecast. Expected is the same number Decide, Today and Where to hold show for the item.',
    focusWhy: (n: number) => `traded under ${n} {U} in 24h, the rules' liquidity line`,
    noPrior: 'no lifecycle prior for this item and span',
    priorTip: (from: string, to: string, exp: string, conf: string, med: string, n: number, lo: string, hi: string, excl: number) =>
      `${from} → ${to}: expected ${exp} (${conf} confidence); raw median ${med} in {U} over ${n} league(s), `
      + `worst..best ${lo}..${hi}` + (excl > 0 ? `; ${excl} league(s) left out for suspect data` : ''),
    conf: (c: string) => c,
  },
  ru: {
    col: {
      name: 'Предмет', category: 'Категория', vol24hDiv: 'Объём 24ч ({U})', hoursTraded24h: 'Часы сделок', stock: 'Запас', stockChg24h: 'Запас 24ч',
      confidence: 'Надёжн. цены', dropLevel: 'Ур. дропа', priorExpected: 'Ожидаемое', priorConf: 'Уверенность', priorMedian: 'Медиана',
      priorAgree: 'Согласны', priorRange: 'Диапазон приора', spark: 'График 7д', h1: '1ч', h24: '24ч', d7: '7д',
    },
    tip: {
      hoursTraded24h: 'Часов со сделками за последние 24', stock: 'Выставленный запас', zValue: 'Устойчивый z-score цены относительно её собственной недавней истории',
      rsi14: 'RSI(14) по часовым ценам', confidence: 'Надёжность цены 0–1', dropLevel: 'Уровень предмета, с которого он начинает выпадать',
      priorExpected: 'Общий главный показатель, тот же на страницах «Решить», «Сегодня» и «Где хранить»: медианное изменение в {U} за период по прошлым лигам, сдвинутое к 0, когда согласны немногие лиги, после стоимости покупки и продажи',
      priorConf: 'высокая: 4+ лиги, согласны 80%+ · средняя: 3+ лиги, согласны 60%+ · низкая: меньше',
      priorMedian: 'Сырая медианная доходность в {U} по прошлым лигам за период, до издержек и без поправки на малое число лиг',
      priorAgree: 'Прошлые лиги, согласные со знаком медианы (k/n)', priorRange: 'Худшая..лучшая прошлая лига, в {U}',
    },
    preset: { liquidMovers: 'Ликвидные движения', cheap: 'Дёшево по циклу лиги', falling: 'Падают к горизонту', oversold: 'Перепроданы, ликвидны' },
    title: 'Рынок',
    descriptive: 'описание — не рекомендация',
    lifecycle: 'Приор по циклу лиги',
    span: 'период',
    yourHorizon: 'ваш горизонт',
    priorNote: '· прошлые лиги — это приоры, а не прогнозы; не проверено. Период меняется в панели контекста выше.',
    search: 'Поиск',
    searchPh: 'название предмета',
    category: 'Категория',
    all: 'все',
    minVolNote: 'Скрывает предметы с оборотом меньше этого числа {U1} за последние 24 часа. В режиме «Фокус» поверх действует порог ликвидности из правил (панель контекста).',
    minVol: 'Мин. объём 24ч ({U})',
    groupBy: 'группировать по категории',
    columns: 'столбцы',
    full: ', все данные',
    fullNote: 'Режим «Все данные» показывает все столбцы; этот выбор действует в режиме «Фокус» (панель контекста).',
    detail: ' · детали',
    defaults: 'по умолчанию',
    viewsTip: 'Встроенные и сохранённые виды',
    viewsNone: '— виды —',
    builtIn: 'Встроенные',
    saved: 'Сохранённые',
    viewName: 'название вида',
    save: 'сохранить',
    deleteTip: 'Удалить выбранный сохранённый вид',
    delete: 'удалить',
    items: 'предметов',
    filters: 'Фильтры (И):',
    remove: 'убрать',
    none: 'нет',
    value: 'значение',
    add: 'добавить',
    clear: 'очистить',
    sortedBy: 'сортировка по |24ч|',
    empty: 'В этой лиге пока нет предметов со свежей статистикой.',
    excluded: (n) => `${plural(n, 'исключена', 'исключены', 'исключено')} ${n} ${plural(n, 'лига', 'лиги', 'лиг')} из-за подозрительных данных`,
    shareAgreeing: 'доля согласных: ',
    noMatch: 'нет предметов под эти фильтры',
    foot1: 'Цены — часовые VWAP из официальной истории биржи валют (CX), им минимум час. Цена {U1} Orb в {U} всегда 1; смотрите её столбец {O}.',
    foot2: 'Столбцы приора показывают, что этот предмет делал на том же отрезке прошлых лиг: это приор, а не прогноз. Ожидаемое — то же число, что показывают для предмета страницы «Решить», «Сегодня» и «Где хранить».',
    focusWhy: (n) => `оборот меньше ${n} {U} за 24ч, порог ликвидности из правил`,
    noPrior: 'для этого предмета и периода нет приора по циклу лиги',
    priorTip: (from, to, exp, conf, med, n, lo, hi, excl) =>
      `${from} → ${to}: ожидаемое ${exp} (уверенность: ${conf}); сырая медиана ${med} в {U} по ${n} ${plural(n, 'лиге', 'лигам', 'лигам')}, `
      + `худшая..лучшая ${lo}..${hi}` + (excl > 0 ? `; ${plural(excl, 'исключена', 'исключены', 'исключено')} ${excl} ${plural(excl, 'лига', 'лиги', 'лиг')} из-за подозрительных данных` : ''),
    conf: (c) => ({ high: 'высокая', medium: 'средняя', low: 'низкая' } as Record<string, string>)[c] ?? c,
  },
});

type Col = 'name' | 'category' | 'priceDiv' | 'priceEx' | 'chg1h' | 'chg24h' | 'chg7d' | 'vol24hDiv' | 'hoursTraded24h'
  | 'stock' | 'stockChg24h' | 'zValue' | 'rsi14' | 'confidence' | 'dropLevel' | 'priorExpected' | 'priorConf' | 'priorMedian' | 'priorAgree' | 'priorRange' | 'spark';
/** Sortable keys: every column but the sparkline, plus |24h| for the "movers" preset. */
type SortKey = Exclude<Col, 'spark'> | 'absChg24h';

const ACCESSORS: Record<SortKey, Accessor<ScreenerRowDto>> = {
  name: (s) => s.row.name, category: (s) => s.row.category, priceDiv: (s) => s.row.priceDiv, priceEx: (s) => s.row.priceEx,
  chg1h: (s) => s.row.chg1h, chg24h: (s) => s.row.chg24h, chg7d: (s) => s.row.chg7d, vol24hDiv: (s) => s.row.vol24hDiv,
  hoursTraded24h: (s) => s.row.hoursTraded24h, stock: (s) => s.row.stock, stockChg24h: (s) => s.row.stockChg24h,
  zValue: (s) => s.row.zValue, rsi14: (s) => s.row.rsi14, confidence: (s) => s.row.confidence,
  dropLevel: (s) => s.dropLevel, priorExpected: (s) => s.prior?.expected, priorConf: (s) => confRank(s.prior?.confidence), priorMedian: (s) => s.prior?.median, priorAgree: (s) => s.prior?.agree, priorRange: (s) => s.prior?.lo,
  absChg24h: (s) => (s.row.chg24h === null ? null : Math.abs(s.row.chg24h)),
};
const SORT_KEYS = Object.keys(ACCESSORS) as SortKey[];
function confRank(c: string | null | undefined): number | null { return c === 'high' ? 3 : c === 'medium' ? 2 : c === 'low' ? 1 : null; }

/** `noise`: a detail column, hidden by default in Focus mode. `prior`: empty when the span has no lifecycle prior. */
interface ColDef { key: Col; label: string; num?: boolean; tip?: string; fixed?: boolean; term?: string; noise?: boolean; prior?: boolean }
const COLUMNS: readonly ColDef[] = [
  { key: 'name', label: T.col.name, fixed: true }, { key: 'category', label: T.col.category },
  { key: 'priceDiv', label: U, term: U.toLowerCase(), num: true }, { key: 'priceEx', label: O, term: O.toLowerCase(), num: true },
  { key: 'chg1h', label: T.col.h1, term: 'chg', num: true, noise: true }, { key: 'chg24h', label: T.col.h24, term: 'chg', num: true }, { key: 'chg7d', label: T.col.d7, term: 'chg', num: true },
  { key: 'vol24hDiv', label: T.col.vol24hDiv, term: 'vol24h', num: true },
  { key: 'hoursTraded24h', label: T.col.hoursTraded24h, term: 'hoursTraded', num: true, noise: true, tip: T.tip.hoursTraded24h },
  { key: 'stock', label: T.col.stock, term: 'stock', num: true, tip: T.tip.stock }, { key: 'stockChg24h', label: T.col.stockChg24h, term: 'stockChg', num: true, noise: true },
  { key: 'zValue', label: 'z', term: 'zScore', num: true, noise: true, tip: T.tip.zValue },
  { key: 'rsi14', label: 'RSI', term: 'rsi', num: true, noise: true, tip: T.tip.rsi14 },
  { key: 'confidence', label: T.col.confidence, term: 'priceConf', num: true, noise: true, tip: T.tip.confidence },
  { key: 'dropLevel', label: T.col.dropLevel, term: 'dropLevel', num: true, noise: true, tip: T.tip.dropLevel },
  { key: 'priorExpected', label: T.col.priorExpected, term: 'expected', num: true, prior: true, tip: T.tip.priorExpected },
  { key: 'priorConf', label: T.col.priorConf, term: 'confidence', prior: true, tip: T.tip.priorConf },
  { key: 'priorMedian', label: T.col.priorMedian, term: 'prior', num: true, noise: true, prior: true, tip: T.tip.priorMedian },
  { key: 'priorAgree', label: T.col.priorAgree, term: 'agree', num: true, noise: true, prior: true, tip: T.tip.priorAgree },
  { key: 'priorRange', label: T.col.priorRange, term: 'range', num: true, noise: true, prior: true, tip: T.tip.priorRange },
  { key: 'spark', label: T.col.spark, term: 'spark' },
];
const FOCUS_DEFAULT: readonly Col[] = COLUMNS.filter((c) => !c.noise).map((c) => c.key);
const COL_KEYS = COLUMNS.map((c) => c.key);

const DEFAULT: ViewState = { q: '', cat: '', minVol: 0, filters: [], sort: 'vol24hDiv', dir: 'desc', cols: null, group: false };
const PRESETS: readonly SavedView[] = [
  { name: T.preset.liquidMovers, state: { q: '', cat: '', minVol: 0, filters: [{ field: 'vol24hDiv', op: '>=', value: IN_EX ? 10_000 : IN_CHAOS ? 1_000 : 50 }], sort: 'absChg24h', dir: 'desc' } },
  { name: T.preset.cheap, state: { q: '', cat: '', minVol: 0, filters: [{ field: 'priorExpected', op: '>=', value: 20 }, { field: 'priorAgree', op: '>=', value: 0.6 }], sort: 'priorExpected', dir: 'desc' } },
  { name: T.preset.falling, state: { q: '', cat: '', minVol: 0, filters: [{ field: 'priorExpected', op: '<=', value: -15 }], sort: 'priorExpected', dir: 'asc' } },
  { name: T.preset.oversold, state: { q: '', cat: '', minVol: 0, filters: [{ field: 'rsi14', op: '<=', value: 30 }, { field: 'vol24hDiv', op: '>=', value: IN_EX ? 2_000 : IN_CHAOS ? 200 : 10 }], sort: 'rsi14', dir: 'asc' } },
];
const LS_COLS = 'exile-ledger.market.cols';
const LS_VIEWS = 'exile-ledger.market.views';

@Component({
  selector: 'app-market-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, DataAgeComponent, FocusNoteComponent, LoadStateComponent, PageHelpComponent, PoedbLinkComponent, SparklineComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .views { display: inline-flex; gap: 6px; align-items: center; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; }
    .chip { font: .75rem var(--mono); padding: 1px 4px 1px 8px; border: 1px solid var(--border); border-radius: 10px; display: inline-flex; gap: 4px; align-items: center; }
    .chip button { border: 0; background: transparent; padding: 0 4px; color: var(--muted); line-height: 1; }
    .chip button:hover { color: var(--down); }
    .add { display: inline-flex; gap: 4px; align-items: center; }
    .add input { width: 70px; }
    details.cols { position: relative; }
    details.cols summary { cursor: pointer; color: var(--muted); list-style: none; border: 1px solid var(--border); border-radius: 4px; padding: 2px 8px; }
    details.cols .menu { position: absolute; z-index: 5; top: 110%; left: 0; background: var(--panel-2); border: 1px solid var(--border); border-radius: 6px;
      padding: 6px 10px; display: grid; grid-template-columns: repeat(2, max-content); gap: 2px 16px; }
    details.cols .menu label { color: var(--text); }
    tr.grp td { background: var(--panel-2); cursor: pointer; font-weight: 600; user-select: none; }
    tr.grp .count { color: var(--muted); font-weight: 400; margin-left: 6px; }
    .q { margin-left: 4px; padding: 0 5px; cursor: help; }
    .sortnote { font: .75rem var(--mono); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }} · {{ leagues.league()?.name ?? '…' }}</h1>
      <app-data-age label="stats" [hour]="asOf()" />
      <span class="label-tag">{{ t.descriptive }}</span>
    </div>
    <app-page-help key="market" />
    @if (dto(); as d) {
      <div class="note info" data-help="market.prior-note">
        <strong appTerm="prior">{{ t.lifecycle }}</strong> · {{ t.span }} {{ view.ctx()?.spanLabel ?? '…' }}
        @if (!view.customSpan() && d.horizon) { (<span appTerm="horizon">{{ t.yourHorizon }}</span>: {{ d.horizon }}) } · {{ d.basis }}
        <span class="muted">{{ t.priorNote }}</span>
      </div>
    }
    <div class="controls" data-help="market.controls">
      <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
      <label>{{ t.category }}
        <select (change)="cat.set(val($event))">
          <option value="" [selected]="cat() === ''">{{ t.all }}</option>
          @for (c of categories(); track c) { <option [value]="c" [selected]="cat() === c">{{ c }}</option> }
        </select>
      </label>
      <label appTerm="vol24h" [termNote]="t.minVolNote">{{ t.minVol }} <input type="number" min="0" step="0.5" [value]="minVol()" (input)="minVol.set(num($event))" /></label>
      <label><input type="checkbox" [checked]="group()" (change)="group.set(!group())" /> {{ t.groupBy }}</label>
      <details class="cols" data-help="market.columns">
        <summary appTerm="columnsMenu">{{ t.columns }} ({{ visible().length }}/{{ columns.length }}{{ view.focus() ? '' : t.full }})</summary>
        <div class="menu">
          @if (!view.focus()) { <p class="muted" style="grid-column: 1 / -1; margin: 0 0 4px; max-width: 320px">{{ t.fullNote }}</p> }
          @for (c of columns; track c.key) {
            <label><input type="checkbox" [checked]="isPicked(c.key)" [disabled]="c.fixed" (change)="toggleCol(c.key)" /> {{ c.label }}@if (c.noise) { <span class="muted">{{ t.detail }}</span> }</label>
          }
          <button (click)="cols.set(null)">{{ t.defaults }}</button>
        </div>
      </details>
      <span class="views" data-help="market.views" appTerm="screenerView">
        <select (change)="applyView(val($event))" [title]="t.viewsTip">
          <option value="" [selected]="activeView() === ''">{{ t.viewsNone }}</option>
          <optgroup [label]="t.builtIn">
            @for (v of presets; track v.name) { <option [value]="'p:' + v.name" [selected]="activeView() === 'p:' + v.name">{{ v.name }}</option> }
          </optgroup>
          @if (saved().length) {
            <optgroup [label]="t.saved">
              @for (v of saved(); track v.name) { <option [value]="'s:' + v.name" [selected]="activeView() === 's:' + v.name">{{ v.name }}</option> }
            </optgroup>
          }
        </select>
        <input type="text" [placeholder]="t.viewName" [value]="viewName()" (input)="viewName.set(val($event))" (keydown.enter)="saveView()" style="width: 110px" />
        <button (click)="saveView()" [disabled]="!viewName().trim()">{{ t.save }}</button>
        <button (click)="deleteView()" [disabled]="!activeView().startsWith('s:')" [title]="t.deleteTip">{{ t.delete }}</button>
      </span>
      <span class="muted mono">{{ rows().length }} / {{ all().length }} {{ t.items }}</span>
    </div>
    <app-focus-note [hidden]="focusHidden()" [why]="focusWhy()" />

    <div class="chips" data-help="market.filters">
      <span class="muted" appTerm="filterChip">{{ t.filters }}</span>
      @for (c of filters(); track $index) {
        <span class="chip">{{ label(c) }}<button (click)="removeChip($index)" [title]="t.remove">×</button></span>
      } @empty { <span class="muted">{{ t.none }}</span> }
      <span class="add">
        <select (change)="newField.set($any(val($event)))">
          @for (f of fieldKeys; track f) { <option [value]="f" [selected]="newField() === f">{{ fields[f].label }}</option> }
        </select>
        <select (change)="newOp.set($any(val($event)))">
          @for (o of ops; track o) { <option [value]="o" [selected]="newOp() === o">{{ opLabel[o] }}</option> }
        </select>
        <input type="number" step="any" [value]="newValue()" (input)="newValue.set(val($event))" (keydown.enter)="addChip()"
          [placeholder]="fields[newField()].pct ? '%' : t.value" />
        <button (click)="addChip()" [disabled]="!validNew()">{{ t.add }}</button>
      </span>
      @if (filters().length) { <button (click)="filters.set([])">{{ t.clear }}</button> }
      @if (sort.key() === 'absChg24h') { <span class="sortnote muted">{{ t.sortedBy }} {{ sort.dir() === 'asc' ? '▲' : '▼' }}</span> }
    </div>

    <section class="panel" data-help="market.table">
      <app-load-state [res]="screener" [empty]="all().length === 0" [emptyText]="t.empty"><ng-template>
        <div class="table-wrap">
          <table class="grid">
            <thead>
              <tr>
                @for (h of visible(); track h.key) {
                  @if (h.key === 'spark') { <th [appTerm]="h.term">{{ h.label }}</th> } @else {
                    <th class="sortable" [class.num]="h.num" [title]="h.tip ?? ''" [appTerm]="h.term"
                      [attr.data-help]="h.key === 'priorExpected' ? 'market.prior' : h.key === 'zValue' ? 'market.signals' : null" (click)="sort.toggle($any(h.key), h.num ? 'desc' : 'asc')">
                      {{ h.label }} {{ sort.indicator($any(h.key)) }}
                    </th>
                  }
                }
              </tr>
            </thead>
            <tbody>
              @for (g of groups(); track g.key) {
                @if (group()) {
                  <tr class="grp" (click)="toggleGroup(g.key)">
                    <td [attr.colspan]="visible().length">{{ collapsed().has(g.key) ? '▸' : '▾' }} {{ g.key }}<span class="count">{{ g.rows.length }}</span></td>
                  </tr>
                }
                @if (!group() || !collapsed().has(g.key)) {
                  @for (s of g.rows; track s.row.itemId) {
                    <tr class="clickable" (click)="open(s)">
                      @for (c of visible(); track c.key) {
                        @switch (c.key) {
                          @case ('name') { <td class="name"><app-poedb-link class="end" [name]="s.row.name" /><a [routerLink]="['/item', s.row.itemId]" [queryParams]="view.q()" (click)="$event.stopPropagation()">{{ s.row.name }}</a></td> }
                          @case ('category') { <td class="muted">{{ s.row.category }}</td> }
                          @case ('priceDiv') { <td class="num" [appPrice]="s.row.priceDiv">{{ s.row.priceDiv | price }}</td> }
                          @case ('priceEx') { <td class="num" [appPrice]="s.row.priceEx" priceIn="other">{{ s.row.priceEx | price }}</td> }
                          @case ('chg1h') { <td class="num" [class]="sign(s.row.chg1h)">{{ s.row.chg1h | pct }}</td> }
                          @case ('chg24h') { <td class="num" [class]="sign(s.row.chg24h)">{{ s.row.chg24h | pct }}</td> }
                          @case ('chg7d') { <td class="num" [class]="sign(s.row.chg7d)">{{ s.row.chg7d | pct }}</td> }
                          @case ('vol24hDiv') { <td class="num">{{ s.row.vol24hDiv | compact }}</td> }
                          @case ('hoursTraded24h') { <td class="num">{{ s.row.hoursTraded24h }}/24</td> }
                          @case ('stock') { <td class="num">{{ s.row.stock | compact }}</td> }
                          @case ('stockChg24h') { <td class="num" [class]="sign(s.row.stockChg24h)">{{ s.row.stockChg24h | pct }}</td> }
                          @case ('zValue') { <td class="num">{{ s.row.zValue | fixed: 2 }}</td> }
                          @case ('rsi14') { <td class="num">{{ s.row.rsi14 | fixed: 0 }}</td> }
                          @case ('confidence') { <td class="num">{{ s.row.confidence | fixed: 2 }}</td> }
                          @case ('dropLevel') { <td class="num">{{ s.dropLevel | int }}</td> }
                          @case ('priorExpected') {
                            <td class="num" [title]="priorTip(s)">
                              <strong [class]="sign(s.prior?.expected)">{{ s.prior?.expected | pct: 0 }}</strong>
                              @if (s.prior && s.prior.excluded > 0) {
                                <span class="badge warn q" appTerm="excluded" [title]="t.excluded(s.prior.excluded)">!</span>
                              }
                            </td>
                          }
                          @case ('priorConf') { <td class="muted">{{ s.prior?.confidence ? t.conf(s.prior.confidence) : '' }}</td> }
                          @case ('priorMedian') { <td class="num" [class]="sign(s.prior?.median)">{{ s.prior?.median | pct: 0 }}</td> }
                          @case ('priorAgree') { <td class="num" [title]="s.prior ? t.shareAgreeing + (s.prior.agree | share) : ''">{{ s.prior?.agree | agree: s.prior?.n }}</td> }
                          @case ('priorRange') {
                            <td class="num muted">@if (s.prior) { {{ s.prior.lo | pct: 0 }} .. {{ s.prior.hi | pct: 0 }} } @else { — }</td>
                          }
                          @case ('spark') { <td><app-spark [values]="s.row.spark" /></td> }
                        }
                      }
                    </tr>
                  }
                }
              } @empty {
                <tr><td [attr.colspan]="visible().length" class="muted">{{ t.noMatch }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      </ng-template></app-load-state>
    </section>
    <p class="muted">{{ t.foot1 }}
      {{ t.foot2 }}</p>
  `,
})
export class MarketPage {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly leagues = inject(LeagueService);
  protected readonly view = inject(ViewService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly label = chipLabel;
  protected readonly columns = COLUMNS;
  protected readonly presets = PRESETS;
  protected readonly fields = FILTER_FIELDS;
  protected readonly fieldKeys = FILTER_FIELD_KEYS;
  protected readonly ops = FILTER_OPS;
  protected readonly opLabel = OP_LABEL;

  protected readonly screener = resource({
    params: () => { const id = this.leagues.leagueId(); return id === null ? undefined : { id, key: this.view.key() }; },
    loader: ({ params, abortSignal }) => this.api.screener(params.id, abortSignal),
  });
  protected readonly dto = computed(() => (this.screener.hasValue() ? this.screener.value() : null));
  protected readonly all = computed<ScreenerRowDto[]>(() => this.dto()?.rows ?? []);
  protected readonly asOf = computed(() => this.all().reduce<number | null>((m, s) => (m === null || s.row.hour > m ? s.row.hour : m), null));
  protected readonly categories = computed(() => [...new Set(this.all().map((s) => s.row.category))].sort());

  // ---- view state (everything a saved view / the URL captures)
  protected readonly q = signal(DEFAULT.q);
  protected readonly cat = signal(DEFAULT.cat);
  protected readonly minVol = signal(DEFAULT.minVol);
  protected readonly filters = signal<FilterChip[]>([]);
  protected readonly sort = new SortState<SortKey>(DEFAULT.sort as SortKey, DEFAULT.dir);
  protected readonly cols = signal<Col[] | null>(null);
  protected readonly group = signal(DEFAULT.group);

  private readonly state = computed<ViewState>(() => ({
    q: this.q(), cat: this.cat(), minVol: this.minVol(), filters: this.filters(),
    sort: this.sort.key(), dir: this.sort.dir(), cols: this.cols(), group: this.group(),
  }));

  /** Focus picks: the chooser's columns, or by default everything but the detail columns. */
  private readonly picked = computed<readonly Col[]>(() => this.cols() ?? FOCUS_DEFAULT);
  /** Full mode: every column. Focus: the picks, minus prior columns when no row has a prior for this span. */
  protected readonly visible = computed(() => {
    if (!this.view.focus()) return COLUMNS;
    const picked = this.picked();
    const anyPrior = this.all().some((s) => !!s.prior);
    return COLUMNS.filter((c) => c.fixed || (picked.includes(c.key) && (anyPrior || !c.prior)));
  });

  /** Everything the page's own controls let through. */
  private readonly matching = computed(() => {
    const q = this.q().trim().toLowerCase(), cat = this.cat(), min = this.minVol();
    const base = this.all().filter((s) => (!q || s.row.name.toLowerCase().includes(q)) && (!cat || s.row.category === cat) && (s.row.vol24hDiv ?? 0) >= min);
    return applyFilters(base, this.filters());
  });
  /** Focus mode also drops markets thinner than the rules' liquidity line. */
  private readonly filtered = computed(() => {
    const rows = this.matching();
    const line = this.view.focus() ? this.view.minVol() : 0;
    return line > 0 ? rows.filter((s) => (s.row.vol24hDiv ?? 0) >= line) : rows;
  });
  protected readonly focusHidden = computed(() => this.matching().length - this.filtered().length);
  protected readonly focusWhy = computed(() => T.focusWhy(this.view.minVol()));
  protected readonly rows = this.sort.apply(this.filtered, ACCESSORS);

  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
  protected readonly groups = computed(() => {
    const rows = this.rows();
    if (!this.group()) return rows.length ? [{ key: '', rows }] : [];
    const m = new Map<string, ScreenerRowDto[]>();
    for (const r of rows) {
      const g = m.get(r.row.category);
      if (g) g.push(r); else m.set(r.row.category, [r]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({ key, rows }));
  });

  // ---- saved views
  protected readonly saved = signal<SavedView[]>(parseSavedViews(readLs(LS_VIEWS)));
  protected readonly activeView = signal('');
  protected readonly viewName = signal('');

  // ---- add-chip form
  protected readonly newField = signal<FilterField>('chg24h');
  protected readonly newOp = signal<FilterOp>('<=');
  protected readonly newValue = signal('');
  protected readonly validNew = computed(() => this.newValue().trim() !== '' && Number.isFinite(Number(this.newValue())));

  constructor() {
    // Columns from localStorage, then whatever the URL specifies on top.
    const lsCols = readLs(LS_COLS)?.split(',').filter((c): c is Col => (COL_KEYS as string[]).includes(c));
    if (lsCols?.length) this.cols.set(lsCols);
    const p = this.route.snapshot.queryParamMap;
    const params: QueryParams = {};
    for (const k of VIEW_PARAMS) params[k] = p.get(k);
    this.applyState(viewFromQuery(params, SORT_KEYS, COL_KEYS));

    effect(() => {
      const cols = this.cols();
      writeLs(LS_COLS, cols ? cols.join(',') : null);
    });
    effect(() => {
      const query = viewToQuery(this.state(), DEFAULT);
      untracked(() => {
        const cur = this.route.snapshot.queryParamMap;
        if (VIEW_PARAMS.every((k) => cur.get(k) === query[k])) return;
        void this.router.navigate([], { relativeTo: this.route, queryParams: query, queryParamsHandling: 'merge', replaceUrl: true });
      });
    });
  }

  private applyState(s: Partial<ViewState>): void {
    if (s.q !== undefined) this.q.set(s.q);
    if (s.cat !== undefined) this.cat.set(s.cat);
    if (s.minVol !== undefined) this.minVol.set(s.minVol);
    if (s.filters !== undefined) this.filters.set([...s.filters]);
    if (s.sort !== undefined && (SORT_KEYS as string[]).includes(s.sort)) { this.sort.key.set(s.sort as SortKey); this.sort.dir.set(s.dir ?? 'desc'); }
    if (s.cols !== undefined) this.cols.set(s.cols ? s.cols.filter((c): c is Col => (COL_KEYS as string[]).includes(c)) : null);
    if (s.group !== undefined) this.group.set(s.group);
  }

  protected applyView(id: string): void {
    this.activeView.set(id);
    const name = id.slice(2);
    const v = id.startsWith('p:') ? PRESETS.find((x) => x.name === name) : this.saved().find((x) => x.name === name);
    if (v) { this.applyState(v.state); if (id.startsWith('s:')) this.viewName.set(name); }
  }
  protected saveView(): void {
    const name = this.viewName().trim();
    if (!name) return;
    this.saved.set(upsertView(this.saved(), { name, state: this.state() }));
    writeLs(LS_VIEWS, JSON.stringify(this.saved()));
    this.activeView.set('s:' + name);
  }
  protected deleteView(): void {
    const id = this.activeView();
    if (!id.startsWith('s:')) return;
    this.saved.set(this.saved().filter((v) => v.name !== id.slice(2)));
    writeLs(LS_VIEWS, JSON.stringify(this.saved()));
    this.activeView.set('');
    this.viewName.set('');
  }

  protected isPicked(c: Col): boolean { return COLUMNS.find((x) => x.key === c)?.fixed === true || this.picked().includes(c); }
  protected toggleCol(c: Col): void {
    const cur = this.picked();
    const next = cur.includes(c) ? cur.filter((k) => k !== c) : COL_KEYS.filter((k) => k === c || cur.includes(k));
    this.cols.set(next.length === FOCUS_DEFAULT.length && next.every((k) => FOCUS_DEFAULT.includes(k)) ? null : next);
  }
  protected toggleGroup(key: string): void {
    const s = new Set(this.collapsed());
    if (s.has(key)) s.delete(key); else s.add(key);
    this.collapsed.set(s);
  }

  protected addChip(): void {
    if (!this.validNew()) return;
    this.filters.set([...this.filters(), { field: this.newField(), op: this.newOp(), value: Number(this.newValue()) }]);
    this.newValue.set('');
  }
  protected removeChip(i: number): void { this.filters.set(this.filters().filter((_, j) => j !== i)); }

  protected priorTip(s: ScreenerRowDto): string {
    const p = s.prior;
    if (!p) return T.noPrior;
    return T.priorTip(p.from, p.to, fmtPct(p.expected, 0), T.conf(p.confidence), fmtPct(p.median, 0), p.n, fmtPct(p.lo, 0), fmtPct(p.hi, 0), p.excluded);
  }

  protected open(s: ScreenerRowDto): void {
    void this.router.navigate(['/item', s.row.itemId], { queryParams: this.view.q() });
  }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected num(e: Event): number { const n = Number((e.target as HTMLInputElement).value); return Number.isFinite(n) ? n : 0; }
}

function readLs(key: string): string | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key); } catch { return null; }
}
function writeLs(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { /* storage full or disabled: the view simply is not persisted */ }
}
