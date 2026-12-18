import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { CompareDto, DecideRowDto } from '../api/types';
import { ANCHOR_NAMES } from '../core/anchors';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { Accessor, SortState } from '../core/sort';
import { COLORS, ChartComponent, ChartSpec, dayTime, pastColor } from '../shared/chart.component';
import { ColDef, ColumnsComponent, ColumnsService, FocusNoteComponent } from '../shared/columns';
import { LoadStateComponent } from '../shared/load-state.component';
import { RULES, ViewService, ruleText } from '../core/view.service';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { IN_EX, U } from '../core/unit';
import { PriceTipDirective } from '../shared/price-tip.directive';

// Decide: every asset (exchange items, uniques, non-unique bases) with one verdict, all measured against the same
// yardstick (purchasing power to the player's horizon). The verdicts and numbers come from the API; this page only
// filters, sorts and draws.

type Col = 'name' | 'kind' | 'price' | 'label' | 'expected' | 'conf' | 'worst' | 'vsBasket' | 'moveDiv' | 'n' | 'vol' | 'sellAt' | 'held' | 'reason';
const ACCESSORS: Record<Col, Accessor<DecideRowDto>> = {
  name: (r) => r.name, kind: (r) => r.kind, price: (r) => r.priceDiv, label: (r) => verdictRank(r.decision), expected: (r) => r.expected,
  conf: (r) => confRank(r.confidence), worst: (r) => r.worstNet, vsBasket: (r) => r.vsBasket, moveDiv: (r) => r.moveDiv, n: (r) => r.n,
  vol: (r) => r.vol24hDiv, sellAt: (r) => r.sellAt, held: (r) => r.heldValueDiv, reason: (r) => r.reason,
};

interface Header extends ColDef { key: Col; num?: boolean; term?: string; sort?: boolean }
/** Columns. Expected is the headline every page shows for an item; the others are its detail. */
const HEADERS: readonly Header[] = dict<readonly Header[]>({
  en: [
    { key: 'name', label: 'Item', sort: true },
    { key: 'kind', label: 'Kind', term: 'assetKind', sort: true },
    { key: 'price', label: 'Price', num: true, sort: true, tip: 'Current price per unit (before launch: past leagues at the same league day)', term: 'div' },
    { key: 'label', label: 'Verdict', term: 'verdict', sort: true },
    { key: 'expected', label: 'Expected', num: true, sort: true, term: 'expected',
      tip: 'The headline, the same on every page: past leagues\' median move against holding {Us} over the span, pulled towards 0 when few leagues agree, after the round-trip cost. Lists rank by it.' },
    { key: 'conf', label: 'Confidence', sort: true, term: 'confidence', tip: 'high: 4+ leagues, 80%+ agree · medium: 3+ leagues, 60%+ agree · low: less' },
    { key: 'worst', label: 'Worst league', num: true, sort: true, term: 'worstNet',
      tip: 'The worst past league after the round-trip cost: what "Store of value" ranks by (safety first).' },
    { key: 'vsBasket', label: 'Purchasing power', num: true, sort: true, noise: true,
      tip: 'Expected change in what it can buy: its median move in {Us} combined with the {U1}\'s own change against everything else. Comparable across every row, the {U1} included', term: 'purchasingPower' },
    { key: 'moveDiv', label: 'Median in {U} (worst..best)', num: true, sort: true, noise: true, tip: 'Raw median move in {Us} over the span, with the worst and best league, before costs and before allowing for few leagues', term: 'range' },
    { key: 'n', label: 'Leagues', num: true, sort: true, noise: true, tip: 'Past leagues behind the move', term: 'leagues' },
    { key: 'vol', label: 'Vol 24h', num: true, sort: true, noise: true, tip: '{Us} traded in the last 24 hours (exchange items): liquid from the rules\' line', term: 'minLiq' },
    { key: 'sellAt', label: 'Sell around', sort: true, tip: 'For buys and holds: the phase it usually peaks in', term: 'sellAround' },
    { key: 'held', label: 'You hold', num: true, sort: true, tip: 'From your stash (exchange items only), value in {U}', term: 'youHold' },
    { key: 'reason', label: 'Why' },
  ],
  ru: [
    { key: 'name', label: 'Предмет', sort: true },
    { key: 'kind', label: 'Тип', term: 'assetKind', sort: true },
    { key: 'price', label: 'Цена', num: true, sort: true, tip: 'Текущая цена за штуку (до старта: прошлые лиги в тот же день лиги)', term: 'div' },
    { key: 'label', label: 'Вердикт', term: 'verdict', sort: true },
    { key: 'expected', label: 'Ожидаемое', num: true, sort: true, term: 'expected',
      tip: 'Главное число, одинаковое на всех страницах: медианное движение в прошлых лигах против хранения {U1} за период, прижатое к 0, когда согласны немногие лиги, после издержек на сделку туда и обратно. Списки упорядочены по нему.' },
    { key: 'conf', label: 'Уверенность', sort: true, term: 'confidence', tip: 'высокая: 4+ лиги, согласны 80%+ · средняя: 3+ лиги, согласны 60%+ · низкая: меньше' },
    { key: 'worst', label: 'Худшая лига', num: true, sort: true, term: 'worstNet',
      tip: 'Худшая прошлая лига после издержек на сделку туда и обратно: по ней упорядочен вердикт «Хранить» (сначала надёжность).' },
    { key: 'vsBasket', label: 'Покупательная способность', num: true, sort: true, noise: true,
      tip: 'Ожидаемое изменение того, что на это можно купить: медианное движение в {U1} вместе с изменением самого {U1} относительно всего остального. Сравнимо во всех строках, включая {U1}', term: 'purchasingPower' },
    { key: 'moveDiv', label: 'Медиана в {U} (худшая..лучшая)', num: true, sort: true, noise: true, tip: 'Сырое медианное движение в {U1} за период, с худшей и лучшей лигой, до издержек и без поправки на малое число лиг', term: 'range' },
    { key: 'n', label: 'Лиги', num: true, sort: true, noise: true, tip: 'Сколько прошлых лиг стоит за движением', term: 'leagues' },
    { key: 'vol', label: 'Объём 24ч', num: true, sort: true, noise: true, tip: 'Сколько {U1} наторговано за последние 24 часа (предметы биржи): ликвидно от порога в правилах', term: 'minLiq' },
    { key: 'sellAt', label: 'Продать около', sort: true, tip: 'Для покупок и удержания: фаза, в которой обычно пик', term: 'sellAround' },
    { key: 'held', label: 'У вас', num: true, sort: true, tip: 'Из вашего тайника (только предметы биржи), стоимость в {U}', term: 'youHold' },
    { key: 'reason', label: 'Почему' },
  ],
});
const confRank = (c: string | null | undefined) => (c === 'high' ? 3 : c === 'medium' ? 2 : c === 'low' ? 1 : 0);

/** What "best" means inside each verdict (the API orders the rows this way). */
export const RANKED_BY: Record<string, string> = dict<Record<string, string>>({
  en: {
    Buy: 'ranked by Expected', SellNow: 'biggest expected loss first', SellLater: 'ranked by Expected',
    Store: 'safest first: by the worst past league', Sell: 'ranked by Expected',
  },
  ru: {
    Buy: 'по Ожидаемому', SellNow: 'сначала самые большие ожидаемые потери', SellLater: 'по Ожидаемому',
    Store: 'сначала самые надёжные: по худшей прошлой лиге', Sell: 'по Ожидаемому',
  },
});

/** Display labels for the API's codes: asset kind and confidence. Unknown codes show as sent. */
const CODES = dict<{ kind: Record<string, string>; conf: Record<string, string> }>({
  en: { kind: { currency: 'currency', unique: 'unique', base: 'base' }, conf: { high: 'high', medium: 'medium', low: 'low' } },
  ru: { kind: { currency: 'валюта', unique: 'уникальный', base: 'база' }, conf: { high: 'высокая', medium: 'средняя', low: 'низкая' } },
});
/** Label for an asset kind code (currency, unique, base). */
export const kindLabel = (k: string) => CODES.kind[k] ?? k;
/** Label for a confidence code (high, medium, low). */
export const confLabel = (c: string) => CODES.conf[c] ?? c;

const T = dict({
  en: {
    title: 'Decide: buy, sell, hold or vendor',
    sub: 'advice only: you place every order yourself · ',
    unvalidated: 'unvalidated',
    subTail: ' priors from few leagues',
    empty: 'No data to decide on yet.',
    span: 'span', horizon: 'your horizon', sellBar: 'sell bar', prices: 'prices',
    every1: 'Every row is measured the same way and ',
    expected: 'Expected',
    every2: ' is the one number to compare: the same value Today, Where to hold, Plan ahead and Market show for that item over this span. Tick rows to draw them in the chart below.',
    rulesInForce: 'Rules in force (change them in the context bar above, they apply to every page):',
    updating: 'updating…',
    compareTitle: 'Compare: purchasing power by league age',
    remove: (n: string) => 'remove ' + n,
    noPast: 'no past-league prices for these',
    filterByVerdict: 'Filter by verdict',
    all: 'All',
    search: 'Search', searchPh: 'name, base or group',
    kind: 'Kind', kAll: 'all', kCurrency: 'currency', kUnique: 'uniques', kBase: 'non-unique bases',
    onlyHeld: 'only what I hold',
    stashBtn: 'Stash search text',
    stashTip: 'Text for the in-game stash search that highlights the items in this list (verdict, kind and "only what I hold" apply). You paste it yourself.',
    stashHead: (n: number) => `Paste into the stash search box (Ctrl+F in the stash) to highlight these ${n} item${n === 1 ? '' : 's'}. One string at a time; the box takes 250 characters.`,
    stashNone: 'Nothing in this list to search for (exchange items and uniques only).',
    stashAlso: 'Also lights up', copy: 'Copy', copied: 'copied',
    rows: (n: number) => `${n} rows`,
    focusWhy: 'vendor and check-by-hand verdicts, and rows without enough history; what you hold always shows',
    noBaseHistory: 'no price history for bases', compare: 'compare',
    priceHistory: 'Price history and detail',
    suspect: 'suspect',
    patch: 'patch',
    nothing: 'nothing matches',
    showMore: (n: number) => `show more (${n} left)`,
    rulesTitle: 'Rares, magic and other non-unique drops',
    rulesNote: 'No documented source prices PoE2 bases or rares, so these are rules of thumb from community sources. Check the trade site by hand before listing.',
    appliesTo: 'Applies to', rule: 'Rule', verdict: 'Verdict', confidence: 'Confidence',
    footer: 'Medians over past leagues are priors, not forecasts; 1.0 is free-to-play with a new player base. Unique prices are asking prices (listings), not sales. Spread wealth: at most a fifth in one item.',
  },
  ru: {
    title: 'Решить: купить, продать, держать или продать торговцу',
    sub: 'только советы: каждый ордер вы размещаете сами · ',
    unvalidated: 'не проверено',
    subTail: ': приоры по немногим лигам',
    empty: 'Пока нет данных для решений.',
    span: 'период', horizon: 'ваш горизонт', sellBar: 'порог продажи', prices: 'цены',
    every1: 'Каждая строка измерена одинаково, и ',
    expected: 'Ожидаемое',
    every2: ' — единственное число для сравнения: то же значение показывают «Сегодня», «Где хранить», «План» и «Рынок» для этого предмета за этот период. Отметьте строки, чтобы нарисовать их на графике ниже.',
    rulesInForce: 'Действующие правила (меняются в панели контекста выше и действуют на всех страницах):',
    updating: 'обновление…',
    compareTitle: 'Сравнение: покупательная способность по возрасту лиги',
    remove: (n) => 'убрать ' + n,
    noPast: 'нет цен прошлых лиг для этих предметов',
    filterByVerdict: 'Фильтр по вердикту',
    all: 'Все',
    search: 'Поиск', searchPh: 'название, база или группа',
    kind: 'Тип', kAll: 'все', kCurrency: 'валюта', kUnique: 'уникальные', kBase: 'неуникальные базы',
    onlyHeld: 'только то, что у меня есть',
    stashBtn: 'Текст для поиска в тайнике',
    stashTip: 'Текст для поиска в тайнике в игре, подсвечивающий предметы этого списка (учитываются вердикт, вид и «только то, что у меня есть»). Вставляете вы сами.',
    stashHead: (n: number) => `Вставьте в поиск тайника (Ctrl+F в тайнике), чтобы подсветить эти предметы (${n}). По одной строке за раз; поле вмещает 250 символов.`,
    stashNone: 'В этом списке нечего искать (только предметы биржи и уникальные).',
    stashAlso: 'Также подсветит', copy: 'Копировать', copied: 'скопировано',
    rows: (n) => `${n} ${plural(n, 'строка', 'строки', 'строк')}`,
    focusWhy: 'вердикты «Торговцу» и «Проверить вручную», а также строки без достаточной истории; то, что у вас есть, видно всегда',
    noBaseHistory: 'для баз нет истории цен', compare: 'сравнить',
    priceHistory: 'История цен и подробности',
    suspect: 'подозрительно',
    patch: 'патч',
    nothing: 'ничего не найдено',
    showMore: (n) => `показать ещё (осталось ${n})`,
    rulesTitle: 'Редкие, магические и другие неуникальные дропы',
    rulesNote: 'Ни один документированный источник не даёт цены баз и редких предметов PoE2, поэтому здесь эмпирические правила из источников сообщества. Перед выставлением проверьте цену на сайте торговли вручную.',
    appliesTo: 'Относится к', rule: 'Правило', verdict: 'Вердикт', confidence: 'Уверенность',
    footer: 'Медианы по прошлым лигам — приоры, а не прогнозы; 1.0 бесплатна, и игроков будет много новых. Цены уникальных предметов — запрашиваемые (предложения), а не сделки. Распределяйте капитал: не больше пятой части в одном предмете.',
  },
});

/** Verdict order and the CSS class of its tag. */
export const VERDICTS: readonly { key: string; cls: string; term: string }[] = [
  { key: 'Buy', cls: 'buy', term: 'vBuy' }, { key: 'SellNow', cls: 'sell', term: 'vSellNow' }, { key: 'SellLater', cls: 'hold', term: 'vSellLater' },
  { key: 'Store', cls: 'store', term: 'vStore' }, { key: 'Sell', cls: 'neutral', term: 'vSell' }, { key: 'Check', cls: 'check', term: 'vCheck' },
  { key: 'Vendor', cls: 'vendor', term: 'vVendor' },
];
export const verdictCls = (d: string) => VERDICTS.find((v) => v.key === d)?.cls ?? 'neutral';
/** Glossary key for a verdict. */
export const verdictTerm = (d: string) => VERDICTS.find((v) => v.key === d)?.term ?? 'verdict';
function verdictRank(d: string): number { const i = VERDICTS.findIndex((v) => v.key === d); return i < 0 ? VERDICTS.length : i; }

/** The default comparison: the three anchors, by name. */
export function anchorKeys(rows: readonly DecideRowDto[]): string[] {
  return ANCHOR_NAMES.map((n) => rows.find((r) => r.kind === 'currency' && r.name === n)?.key).filter((k): k is string => !!k);
}

/** The compare chart: one line per asset, purchasing power by league day. The Divine is drawn in its own colour. */
export function compareSpec(c: CompareDto, divineKey: string | undefined): ChartSpec {
  return {
    mode: 'day',
    series: c.series.map((s, i) => ({
      kind: 'line' as const, title: s.name, legend: false, format: 'fixed' as const, width: s.key === divineKey ? 3 : 2,
      color: s.key === divineKey ? COLORS.div : pastColor(i),
      data: s.power.flatMap((v, k) => (typeof v === 'number' && Number.isFinite(v) ? [{ time: dayTime(c.days[k]), value: v }] : [])),
    })),
  };
}

const PAGE = 150;
/** Verdicts Focus mode hides: no trade to make. */
const FOCUS_HIDES = new Set(['Vendor', 'Check']);

@Component({
  selector: 'app-decide-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, ChartComponent, ColumnsComponent, FocusNoteComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .stash-search .ss-row { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
    .stash-search code { flex: 1; overflow-wrap: anywhere; font: .75rem var(--mono); background: var(--panel-2); padding: 4px 6px; border-radius: 3px; }
    .summary { font-size: .9375rem; line-height: 1.5; color: var(--heading); }
    .facts { display: flex; flex-wrap: wrap; gap: 4px 22px; margin-bottom: 8px; }
    .facts .k { color: var(--muted); margin-right: 6px; }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
    .tabs button { font: .75rem var(--mono); padding: 3px 9px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel); color: var(--text); cursor: pointer; }
    .tabs button.on { border-color: var(--accent); color: var(--accent); }
    .v { font: .6875rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.vendor, .v.neutral { color: var(--muted); }
    td.reason { color: var(--muted); font-size: .75rem; max-width: 480px; }
    .kind { font: .625rem var(--mono); color: var(--muted); }
    .cmp-keys { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
    .cmp-keys button { font: .75rem var(--mono); border: 1px solid var(--border); border-radius: 10px; background: var(--panel-2); color: var(--text); padding: 2px 8px; cursor: pointer; }
    .swatch { display: inline-block; width: 10px; height: 3px; vertical-align: middle; margin-right: 5px; }
    tr.held td { background: var(--panel-2); }
    input[type=checkbox] { margin: 0 6px 0 0; }
    .rules { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: .75rem; color: var(--muted); }
    .rules .changed { color: var(--accent); }
    .ranked { font-size: .75rem; color: var(--muted); margin-left: 6px; }
    td.exp { font-weight: 600; }
    .conf { font: .625rem var(--mono); padding: 0 5px; border-radius: 6px; border: 1px solid var(--border); color: var(--muted); }
    .conf.high { color: var(--up); border-color: var(--up-border); }
    .conf.medium { color: var(--accent); border-color: var(--accent-border); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}<span appTerm="unvalidated">{{ t.unvalidated }}</span>{{ t.subTail }}</span>
    </div>
    <app-page-help key="decide" />

    <app-load-state [res]="decide" [empty]="!dto()?.rows?.length" [emptyText]="t.empty">
      <ng-template>
        @let d = dto()!;
        <section class="panel" data-help="decide.summary">
          <p class="summary">{{ d.summary }}</p>
          <div class="facts">
            <span><span class="k" appTerm="phase">{{ t.span }}</span><strong>{{ d.from }} → {{ d.to }}</strong></span>
            @if (d.horizon) { <span><span class="k" appTerm="horizon">{{ t.horizon }}</span>{{ d.horizon }}</span> }
            <span><span class="k" appTerm="sellBar">{{ t.sellBar }}</span><span class="mono">{{ d.thresholds.minSellEx | compact }} Ex@if (!inEx) { ≈ {{ d.minSellDiv | price }} {{ unit }} }</span></span>
            <span><span class="k" appTerm="priceLeague">{{ t.prices }}</span>{{ d.priceBasis }}</span>
          </div>
          <p class="muted">{{ t.every1 }}<strong appTerm="expected">{{ t.expected }}</strong>{{ t.every2 }}</p>
          <div class="rules" data-help="decide.thresholds">
            <span>{{ t.rulesInForce }}</span>
            @for (t of rules; track t.key) {
              <span [class.changed]="d.thresholds[t.key] !== d.defaults[t.key]" [title]="t.tip">{{ t.label }} {{ ruleText(t.key, d.thresholds[t.key], view.perDiv()) }}</span>
            }
            @if (decide.isLoading()) { <span>{{ t.updating }}</span> }
          </div>
        </section>

        <section class="panel" data-help="decide.compare">
          <h2 appTerm="compare">{{ t.compareTitle }}</h2>
          <div class="cmp-keys">
            @for (s of compareSeries(); track s.key; let i = $index) {
              <button type="button" (click)="toggleCompare(s.key)" [title]="t.remove(s.name)">
                <span class="swatch" [style.background]="s.key === divineKey() ? colors.div : pastColor(i)"></span>{{ s.name }} ×</button>
            }
          </div>
          @if (compareSpecSig(); as spec) {
            <app-chart [spec]="spec" [height]="260" [emptyText]="t.noPast" />
            <p class="muted">{{ compareNote() }}</p>
          }
        </section>

        <div class="tabs" role="group" [attr.aria-label]="t.filterByVerdict" data-help="decide.verdicts">
          <button type="button" [class.on]="verdict() === null" (click)="verdict.set(null)">{{ t.all }} {{ d.rows.length }}</button>
          @for (c of d.counts; track c.decision) {
            <button type="button" [class.on]="verdict() === c.decision" (click)="verdict.set(c.decision)" [appTerm]="term(c.decision)">{{ c.label }} {{ c.count }}</button>
          }
          @if (verdict() && rankedBy[verdict()!]) { <span class="ranked">{{ rankedBy[verdict()!] }}</span> }
        </div>
        <div class="controls" data-help="decide.controls">
          <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
          <label>{{ t.kind }}
            <select (change)="kind.set(val($event))">
              <option value="" [selected]="kind() === ''">{{ t.kAll }}</option><option value="currency" [selected]="kind() === 'currency'">{{ t.kCurrency }}</option><option value="unique" [selected]="kind() === 'unique'">{{ t.kUnique }}</option>
              <option value="base" [selected]="kind() === 'base'">{{ t.kBase }}</option>
            </select></label>
          <label appTerm="youHold"><input type="checkbox" [checked]="heldOnly()" (change)="heldOnly.set(!heldOnly())" />{{ t.onlyHeld }}</label>
          <button type="button" (click)="stashSearch()" [title]="t.stashTip" data-help="decide.stash">{{ t.stashBtn }}</button>
          <span class="muted mono">{{ t.rows(rows().length) }}</span>
          <app-columns table="decide" [defs]="headers" />
        </div>

        @if (stash(); as ss) {
          <section class="panel stash-search">
            @if (ss.strings.length) {
              <p class="muted">{{ t.stashHead(ss.count) }}</p>
              @for (str of ss.strings; track $index) {
                <div class="ss-row"><code>{{ str }}</code><button type="button" (click)="copy(str, $index)">{{ copiedAt() === $index ? t.copied : t.copy }}</button></div>
              }
              @if (ss.alsoMatches.length) { <p class="muted">{{ t.stashAlso }}: {{ ss.alsoMatches.join(', ') }}</p> }
            } @else { <p class="muted">{{ t.stashNone }}</p> }
          </section>
        }

        <section class="panel" data-help="decide.table">
          <app-focus-note [hidden]="focusHidden()" [why]="t.focusWhy" />
          <div class="table-wrap">
            <table class="grid">
              <thead><tr>
                @for (h of headers; track h.key) {
                  @if (vis().has(h.key)) {
                    @if (h.sort) {
                      <th class="sortable" [class.num]="h.num" [title]="h.tip ?? ''" [appTerm]="h.term" (click)="sort.toggle(h.key, h.num ? 'desc' : 'asc')">
                        {{ h.label }} {{ sort.indicator(h.key) }}</th>
                    } @else { <th [title]="h.tip ?? ''">{{ h.label }}</th> }
                  }
                }
              </tr></thead>
              <tbody>
                @for (r of shown(); track r.key) {
                  <tr [class.held]="!!r.held">
                    <td class="name">
                      <input type="checkbox" [checked]="compareKeys().includes(r.key)" [disabled]="r.kind === 'base'"
                        (change)="toggleCompare(r.key)" [title]="r.kind === 'base' ? t.noBaseHistory : t.compare" />
                      <app-poedb-link class="end" [name]="r.name" />
                      @if (r.kind === 'currency' && r.itemId) { <a [routerLink]="['/item', r.itemId]">{{ r.name }}</a> }
                      @else if (r.kind === 'unique' && r.uniqueKey) { <a routerLink="/uniques" [queryParams]="{ u: r.uniqueKey }" [title]="t.priceHistory">{{ r.name }}</a> }
                      @else { {{ r.name }} }
                      @if (r.baseType && r.kind === 'unique') { <span class="muted"> {{ r.baseType }}</span> }
                      @if (r.suspect) { <span class="v check" [title]="r.suspect" appTerm="suspect">{{ t.suspect }}</span> }
                      @if (r.caveat) { <span class="caveat-tag" appTerm="caveat" [title]="r.caveat">{{ t.patch }}</span> }
                    </td>
                    @if (vis().has('kind')) { <td><span class="kind">{{ kindLabel(r.kind) }}</span>&nbsp;<span class="muted">{{ r.group }}</span></td> }
                    @if (vis().has('price')) { <td class="num" [appPrice]="r.priceDiv" [priceNote]="r.liquidity">{{ r.priceDiv | price }}</td> }
                    @if (vis().has('label')) { <td><span class="v" [class]="'v ' + cls(r.decision)" [appTerm]="term(r.decision)">{{ r.label }}</span></td> }
                    @if (vis().has('expected')) { <td class="num exp" [class]="'num exp ' + sign(r.expected)">{{ r.expected | pct: 0 }}</td> }
                    @if (vis().has('conf')) { <td>@if (r.confidence) { <span class="conf" [class]="'conf ' + r.confidence">{{ confLabel(r.confidence) }}</span> }</td> }
                    @if (vis().has('worst')) { <td class="num" [class]="sign(r.worstNet)">{{ r.worstNet | pct: 0 }}</td> }
                    @if (vis().has('vsBasket')) { <td class="num" [class]="sign(r.vsBasket)">{{ r.vsBasket | pct: 0 }}</td> }
                    @if (vis().has('moveDiv')) {
                      <td class="num">
                        <span [class]="sign(r.moveDiv)">{{ r.moveDiv | pct: 0 }}</span>
                        @if (r.n) { <span class="muted"> {{ r.loDiv | pct: 0 }}..{{ r.hiDiv | pct: 0 }}</span> }
                      </td>
                    }
                    @if (vis().has('n')) { <td class="num">{{ r.n }}</td> }
                    @if (vis().has('vol')) { <td class="num">{{ r.vol24hDiv | compact }}</td> }
                    @if (vis().has('sellAt')) { <td class="muted">{{ r.sellAt }}</td> }
                    @if (vis().has('held')) { <td class="num">@if (r.held) { {{ r.held | compact }} <span class="muted" [appPrice]="r.heldValueDiv">({{ r.heldValueDiv | price }} {{ u }})</span> }</td> }
                    @if (vis().has('reason')) { <td class="reason">{{ r.reason }}</td> }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="vis().size" class="muted">{{ t.nothing }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (rows().length > shown().length) {
            <button type="button" (click)="limit.set(limit() + ${PAGE})">{{ t.showMore(rows().length - shown().length) }}</button>
          }
        </section>

        @if (d.rules.length) {
          <section class="panel" data-help="decide.rules">
            <h2>{{ t.rulesTitle }}</h2>
            <p class="muted">{{ t.rulesNote }}</p>
            <table class="grid">
              <thead><tr><th>{{ t.appliesTo }}</th><th>{{ t.rule }}</th><th appTerm="verdict">{{ t.verdict }}</th><th appTerm="ruleConfidence">{{ t.confidence }}</th></tr></thead>
              <tbody>
                @for (r of d.rules; track $index) {
                  <tr><td>{{ r.appliesTo }}</td><td>{{ r.rule }}</td><td>{{ r.verdict }}</td>
                    <td class="muted"><a [href]="r.source" target="_blank" rel="noopener">{{ confLabel(r.confidence) }}</a></td></tr>
                }
              </tbody>
            </table>
          </section>
        }
        <p class="muted">{{ t.footer }}</p>
      </ng-template>
    </app-load-state>
  `,
})
export class DecidePage {
  private readonly api = inject(ApiService);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly headers = HEADERS;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly inEx = IN_EX;
  protected readonly unit = U;
  protected readonly kindLabel = kindLabel;
  protected readonly confLabel = confLabel;
  protected readonly sign = signClass;
  protected readonly cls = verdictCls;
  protected readonly term = verdictTerm;
  protected readonly colors = COLORS;
  protected readonly pastColor = pastColor;

  protected readonly rules = RULES;
  protected readonly ruleText = ruleText;
  protected readonly rankedBy = RANKED_BY;
  protected readonly view = inject(ViewService);
  protected readonly vis = inject(ColumnsService).visible('decide', HEADERS);

  // League, span and rules come from the context bar (sent with every call): the same verdicts every page uses.
  protected readonly decide = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.decide(abortSignal) });
  private readonly last = signal<ReturnType<typeof this.decide.value> | null>(null);
  /** Keeps the old rows on screen while new verdicts load. */
  protected readonly dto = computed(() => (this.decide.hasValue() ? this.decide.value() : this.last()) ?? null);

  // Deep links from other pages: ?q=, ?kind=, ?verdict=, ?held=1.
  protected readonly q = signal(this.query.get('q') ?? '');
  protected readonly kind = signal(this.query.get('kind') ?? '');
  protected readonly verdict = signal<string | null>(this.query.get('verdict'));
  protected readonly heldOnly = signal(this.query.get('held') === '1');
  protected readonly limit = signal(PAGE);
  protected readonly stash = signal<Awaited<ReturnType<ApiService['stashSearch']>> | null>(null);
  protected readonly copiedAt = signal<number | null>(null);
  protected async stashSearch(): Promise<void> {
    this.copiedAt.set(null);
    this.stash.set(await this.api.stashSearch(this.verdict(), this.heldOnly(), this.kind() || null));
  }
  protected async copy(text: string, i: number): Promise<void> {
    try { await navigator.clipboard.writeText(text); this.copiedAt.set(i); } catch { this.copiedAt.set(null); }
  }
  // Verdict order first (the API orders by purchasing power inside each verdict; the sort is stable).
  protected readonly sort = new SortState<Col>('label', 'asc');

  private readonly matching = computed(() => {
    const terms = searchTerms(this.q()), kind = this.kind(), verdict = this.verdict(), held = this.heldOnly();
    return (this.dto()?.rows ?? []).filter((r) => (!kind || r.kind === kind) && (!verdict || r.decision === verdict) && (!held || !!r.held)
      && matchesAll(terms, r.name, r.baseType ?? '', r.group));
  });
  /** Focus mode: no vendor/check rows and nothing without a usable history, except what you hold or explicitly filter to. */
  private readonly filtered = computed(() => {
    const rows = this.matching();
    if (!this.view.focus() || this.verdict()) return rows;
    return rows.filter((r) => !!r.held || (!FOCUS_HIDES.has(r.decision) && r.expected !== null));
  });
  protected readonly focusHidden = computed(() => this.matching().length - this.filtered().length);
  protected readonly rows = this.sort.apply(this.filtered, ACCESSORS);
  protected readonly shown = computed(() => this.rows().slice(0, this.limit()));

  // Compare: the picked keys, or the three anchors until something is picked.
  private readonly picked = signal<string[] | null>(null);
  protected readonly compareKeys = computed(() => this.picked() ?? anchorKeys(this.dto()?.rows ?? []));
  protected readonly divineKey = computed(() => anchorKeys(this.dto()?.rows ?? [])[0]);
  protected readonly compare = resource({
    params: () => (this.compareKeys().length ? this.compareKeys() : undefined),
    loader: ({ params, abortSignal }) => this.api.compare(params, abortSignal),
  });
  protected readonly compareSeries = computed(() => (this.compare.hasValue() ? this.compare.value()?.series ?? [] : []));

  protected toggleCompare(key: string): void {
    const cur = this.compareKeys();
    this.picked.set(cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key].slice(-8));
  }
  private readonly compareDto = computed(() => (this.compare.hasValue() ? this.compare.value() ?? null : null));
  protected readonly compareSpecSig = computed(() => { const c = this.compareDto(); return c ? compareSpec(c, this.divineKey()) : null; });
  protected readonly compareNote = computed(() => this.compareDto()?.note ?? '');
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }

  constructor() {
    effect(() => { if (this.decide.hasValue()) this.last.set(this.decide.value()); });
  }
}
