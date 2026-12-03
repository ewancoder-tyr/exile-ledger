import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { StoreRowDto } from '../api/types';
import { ANCHOR_NAMES, byAnchorOrder } from '../core/anchors';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { Accessor, SortState } from '../core/sort';
import { AccuracyNoteComponent } from '../shared/accuracy-note.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { ColDef, ColumnsComponent, ColumnsService, FocusNoteComponent } from '../shared/columns';
import { ViewService } from '../core/view.service';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';

type Col = 'name' | 'category' | 'worstNet' | 'expected' | 'vsDiv' | 'vsEx' | 'vsChaos' | 'vsBasket' | 'netVsDiv' | 'range' | 'n' | 'agree' | 'vol24hDiv';

const ACCESSORS: Record<Col, Accessor<StoreRowDto>> = {
  name: (r) => r.name, category: (r) => r.category, worstNet: (r) => r.worstNet, expected: (r) => r.expected, vsDiv: (r) => r.vsDiv,
  vsEx: (r) => r.vsEx, vsChaos: (r) => r.vsChaos, vsBasket: (r) => r.vsBasket, netVsDiv: (r) => r.netVsDiv, range: (r) => r.loVsDiv,
  n: (r) => r.n, agree: (r) => r.agree, vol24hDiv: (r) => r.vol24hDiv,
};

interface Header extends ColDef { key: Col; num?: boolean; term?: string }
/** Worst league is the ranking (this page is about not losing); Expected is the headline every page shows; the rest is detail. */
export const HOLD_COLS: readonly Header[] = dict<readonly Header[]>({
  en: [
    { key: 'name', label: 'Item' },
    { key: 'category', label: 'Category', noise: true },
    { key: 'worstNet', term: 'worstNet', label: 'Worst league', num: true, tip: 'Its worst past league over this span, after the round-trip cost: the ranking. Above 0 = beat holding Divines even then' },
    { key: 'expected', term: 'expected', label: 'Expected', num: true, tip: 'The same number every page shows: median against holding Divines, pulled towards 0 for few leagues, after costs' },
    { key: 'vsDiv', term: 'div', label: 'In Div', num: true, tip: 'Median change of its value measured in Divine Orbs. 0% = as good as holding Divines' },
    { key: 'vsEx', term: 'ex', label: 'In Ex', num: true, noise: true, tip: 'Median change of its value measured in Exalted Orbs' },
    { key: 'vsChaos', term: 'chaos', label: 'In Chaos', num: true, noise: true, tip: 'Median change of its value measured in Chaos Orbs' },
    { key: 'vsBasket', term: 'purchasingPower', label: 'Purchasing power', num: true, tip: 'Median change against a volume-weighted basket of everything else traded: what holding it does to what you can buy' },
    { key: 'netVsDiv', term: 'afterCosts', label: 'After costs', num: true, noise: true, tip: 'In Div, after the round-trip switching cost (buy it now, sell it back for Divines later)' },
    { key: 'range', term: 'range', label: 'Worst..best', num: true, noise: true, tip: 'Worst and best past league, in Div, before costs' },
    { key: 'n', term: 'leagues', label: 'Leagues', num: true, noise: true, tip: 'Past leagues with data for this span' },
    { key: 'agree', term: 'beatDiv', label: 'Beat Div', num: true, tip: 'Past leagues in which holding it beat holding Divines' },
    { key: 'vol24hDiv', term: 'vol24h', label: 'Liquid (vol 24h)', num: true, tip: 'Traded value over the last 24h, in Div. "thin" = too little volume to move real wealth in and out' },
  ],
  ru: [
    { key: 'name', label: 'Предмет' },
    { key: 'category', label: 'Категория', noise: true },
    { key: 'worstNet', term: 'worstNet', label: 'Худшая лига', num: true, tip: 'Худшая прошлая лига за этот период после издержек на обмен туда и обратно: по ней идёт сортировка. Выше 0 = даже тогда было лучше, чем держать Divine' },
    { key: 'expected', term: 'expected', label: 'Ожидаемое', num: true, tip: 'То же число, что на всех страницах: медиана против хранения Divine, притянутая к 0 при малом числе лиг, после издержек' },
    { key: 'vsDiv', term: 'div', label: 'В Div', num: true, tip: 'Медианное изменение стоимости в Divine Orb. 0% = так же хорошо, как держать Divine' },
    { key: 'vsEx', term: 'ex', label: 'В Ex', num: true, noise: true, tip: 'Медианное изменение стоимости в Exalted Orb' },
    { key: 'vsChaos', term: 'chaos', label: 'В Chaos', num: true, noise: true, tip: 'Медианное изменение стоимости в Chaos Orb' },
    { key: 'vsBasket', term: 'purchasingPower', label: 'Покупательная способность', num: true, tip: 'Медианное изменение против корзины всего остального, взвешенной по объёму торгов: как хранение влияет на то, что вы сможете купить' },
    { key: 'netVsDiv', term: 'afterCosts', label: 'После издержек', num: true, noise: true, tip: 'В Div, после стоимости перехода туда и обратно (купить сейчас, позже продать обратно за Divine)' },
    { key: 'range', term: 'range', label: 'Худшая..лучшая', num: true, noise: true, tip: 'Худшая и лучшая прошлая лига, в Div, до издержек' },
    { key: 'n', term: 'leagues', label: 'Лиги', num: true, noise: true, tip: 'Прошлые лиги с данными за этот период' },
    { key: 'agree', term: 'beatDiv', label: 'Лучше Div', num: true, tip: 'Прошлые лиги, в которых хранить его было выгоднее, чем Divine' },
    { key: 'vol24hDiv', term: 'vol24h', label: 'Ликвидность (объём 24ч)', num: true, tip: 'Объём торгов за последние 24ч, в Div. «тонкий» = слишком мало объёма, чтобы перевести туда и обратно настоящий капитал' },
  ],
});

const T = dict({
  en: {
    title: 'Where to keep your wealth',
    adviceOnly: 'advice only: you place every order yourself',
    toLongterm: 'After the league: where to hold in Standard → Long term',
    intro: "Every number here is a median over past PoE2 leagues for this span. 'In Div' 0% means 'as good as holding Divines'. Purchasing power shows what holding it does to what you can buy.",
    empty: 'No past-league data for this span yet.',
    span: 'span',
    switchCost: 'switching cost',
    roundTrip: 'round trip (in and back out)',
    purchasingPower: 'purchasing power',
    basket: (items: number, leagues: number) => ` = against a volume-weighted basket of ${items} items, ${leagues} past leagues`,
    horizonSpan: (h: string) => `span set by your horizon: ${h}`,
    explain: 'In a live league the numbers count only what is left of the usual move from today\'s price (a "now ±x%" tag shows how far an item already is from its typical price for this phase). Divine, Exalted and Chaos are pinned on top. The highlighted row is where history says to keep wealth over this span: Divines unless something beat them in every past league even after costs. Change the span in the context bar above.',
    rankStrong: 'Ranked by the worst past league after costs: safety first.',
    expected: 'Expected',
    rankRest: 'is the same number Decide, Today, Plan ahead and Market show for an item over this span; sort by it to see the biggest typical gain instead.',
    search: 'Search',
    searchPh: 'item name or category',
    counts: (shown: number, total: number, pinned: number) => `${shown} / ${total} items + ${pinned} pinned`,
    focusWhy: (vol: number, leagues: number) => `thin markets (under ${vol} Div/day) and fewer than ${leagues} past leagues; the anchors always show`,
    noMatch: 'no other item matches',
    footer: 'Medians over past leagues are priors, not forecasts; 1.0 is free-to-play with a new player base. Before trading costs unless the column says otherwise. Do not move everything into one item: spread it.',
    best: 'best',
    anchor: 'anchor',
    patch: 'patch',
    movedTip: (p: string) => `Already ${p} against its typical price for this phase in the live league: the numbers show what is left of the usual move from the current price.`,
    now: 'now',
    divineYardstick: 'Divine is the yardstick: it cannot beat itself',
    beatTip: (share: string) => `beat holding Divines in ${share} of past leagues`,
    thin: 'thin',
  },
  ru: {
    title: 'Где хранить капитал',
    adviceOnly: 'только советы: каждую сделку вы делаете сами',
    toLongterm: 'После лиги: где хранить в Standard → Долгий срок',
    intro: 'Каждое число здесь — медиана по прошлым лигам PoE2 за этот период. «В Div» 0% значит «так же хорошо, как держать Divine». Покупательная способность показывает, как хранение влияет на то, что вы сможете купить.',
    empty: 'Пока нет данных прошлых лиг за этот период.',
    span: 'период',
    switchCost: 'стоимость перехода',
    roundTrip: 'туда и обратно',
    purchasingPower: 'покупательная способность',
    basket: (items, leagues) => ` = против корзины из ${items} ${plural(items, 'предмета', 'предметов', 'предметов')}, взвешенной по объёму, ${leagues} ${plural(leagues, 'прошлая лига', 'прошлые лиги', 'прошлых лиг')}`,
    horizonSpan: (h) => `период задан вашим горизонтом: ${h}`,
    explain: 'В текущей лиге числа учитывают только то, что осталось от обычного движения от сегодняшней цены (метка «сейчас ±x%» показывает, насколько предмет уже отошёл от своей типичной цены для этой фазы). Divine, Exalted и Chaos закреплены сверху. Подсвеченная строка — где, по истории, стоит держать капитал за этот период: Divine, если только что-то не обгоняло их в каждой прошлой лиге даже после издержек. Период меняется в панели контекста выше.',
    rankStrong: 'Сортировка по худшей прошлой лиге после издержек: сначала безопасность.',
    expected: 'Ожидаемое',
    rankRest: '— то же число, что «Решить», «Сегодня», «План» и «Рынок» показывают для предмета за этот период; отсортируйте по нему, чтобы увидеть самую большую типичную прибыль.',
    search: 'Поиск',
    searchPh: 'название предмета или категория',
    counts: (shown, total, pinned) => `${shown} / ${total} ${plural(total, 'предмет', 'предмета', 'предметов')} + ${pinned} ${plural(pinned, 'закреплённый', 'закреплённых', 'закреплённых')}`,
    focusWhy: (vol, leagues) => `тонкие рынки (меньше ${vol} Div/день) и меньше ${leagues} ${plural(leagues, 'прошлой лиги', 'прошлых лиг', 'прошлых лиг')}; якоря видны всегда`,
    noMatch: 'больше ничего не найдено',
    footer: 'Медианы по прошлым лигам — это приоры, а не прогнозы; 1.0 бесплатна, и игроки будут новые. До торговых издержек, если в столбце не сказано иное. Не вкладывайте всё в один предмет: распределяйте.',
    best: 'лучшее',
    anchor: 'якорь',
    patch: 'патч',
    movedTip: (p) => `Уже ${p} от своей типичной цены для этой фазы в текущей лиге: числа показывают, что осталось от обычного движения от текущей цены.`,
    now: 'сейчас',
    divineYardstick: 'Divine — это мерило: он не может обогнать сам себя',
    beatTip: (share) => `было лучше, чем держать Divine, в ${share} прошлых лиг`,
    thin: 'тонкий',
  },
});

/** Anchor rows (pinned on top, Divine / Exalted / Chaos) and the rest. */
export function pinAnchors(rows: readonly StoreRowDto[]): { pinned: StoreRowDto[]; rest: StoreRowDto[] } {
  return { pinned: byAnchorOrder(rows.filter((r) => r.anchor)), rest: rows.filter((r) => !r.anchor) };
}

@Component({
  selector: 'app-hold-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, AccuracyNoteComponent, ColumnsComponent, FocusNoteComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .verdict { font-size: .9375rem; line-height: 1.5; color: var(--heading); }
    .facts { display: flex; flex-wrap: wrap; gap: 4px 22px; margin-bottom: 12px; }
    .facts .k { color: var(--muted); margin-right: 6px; }
    tr.pin td { background: var(--panel-2); }
    tr.pin td.name { font-weight: 600; }
    tr.pin.last td { border-bottom: 2px solid var(--border); }
    tr.best td { background: var(--best-bg); }
    tr.best td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
    .tag { font: .625rem var(--mono); padding: 0 5px; border-radius: 8px; border: 1px solid var(--border); color: var(--muted); margin-left: 6px; }
    .tag.best { color: var(--accent); border-color: var(--accent); }
    .tag.thin { color: var(--warn); border-color: var(--warn); }
    .rank { font-size: .8125rem; margin: 6px 0 0; }
    td.ws, td.exp { font-weight: 600; }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.adviceOnly }}</span>
      @if (dto(); as d) { <app-accuracy-note data-help="hold.accuracy" [acc]="d.accuracy" focus="hold" /> }
      <a routerLink="/longterm" [queryParams]="view.q()">{{ t.toLongterm }}</a>
    </div>
    <app-page-help key="hold" />

    <div class="note info">{{ t.intro }}</div>

    <app-load-state [res]="store" [empty]="!dto()?.rows?.length" [emptyText]="t.empty">
      <ng-template>
        @let d = dto()!;
        <section class="panel" data-help="hold.verdict">
          <p class="verdict">{{ d.verdict }}</p>
          <div class="facts">
            <span><span class="k">{{ t.span }}</span><strong>{{ d.from }} → {{ d.to }}</strong></span>
            <span data-help="hold.cost"><span class="k" appTerm="switchCost">{{ t.switchCost }}</span><span class="mono">{{ d.switchCost * 100 | fixed: 1 }}%</span>
              <span class="muted"> {{ t.roundTrip }}</span></span>
            <span class="muted"><span appTerm="purchasingPower">{{ t.purchasingPower }}</span>{{ t.basket(d.basketItems, d.basketLeagues) }}</span>
            @if (d.context.horizon) { <span class="muted">{{ t.horizonSpan(d.context.horizon) }}</span> }
          </div>
          <p class="muted">{{ t.explain }}</p>
          <p class="rank"><strong>{{ t.rankStrong }}</strong> <span appTerm="expected">{{ t.expected }}</span> {{ t.rankRest }}</p>
        </section>

        <div class="controls" data-help="hold.filters">
          <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
          <span class="muted mono">{{ t.counts(rest().length, split().rest.length, split().pinned.length) }}</span>
          <app-columns table="hold" [defs]="headers" />
        </div>

        <section class="panel" data-help="hold.table">
          <app-focus-note [hidden]="focusHidden()" [why]="t.focusWhy(view.rules()?.minVolDiv ?? 0, view.rules()?.minLeagues ?? 3)" />
          <div class="table-wrap">
            <table class="grid hold">
              <thead><tr>
                @for (h of headers; track h.key) {
                  @if (vis().has(h.key)) {
                    <th class="sortable" [class.num]="h.num" [title]="h.tip ?? ''" [appTerm]="h.term" (click)="sort.toggle(h.key, h.num ? 'desc' : 'asc')">
                      {{ h.label }} {{ sort.indicator(h.key) }}</th>
                  }
                }
              </tr></thead>
              <tbody>
                @for (r of split().pinned; track r.itemId; let last = $last) {
                  <ng-container *ngTemplateOutlet="row; context: { $implicit: r, pin: true, last }" />
                }
                @for (r of rest(); track r.itemId) {
                  <ng-container *ngTemplateOutlet="row; context: { $implicit: r, pin: false, last: false }" />
                } @empty {
                  <tr><td [attr.colspan]="vis().size" class="muted">{{ t.noMatch }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>
        <p class="muted">{{ t.footer }}</p>
      </ng-template>
    </app-load-state>

    <ng-template #row let-r let-pin="pin" let-last="last">
      <tr [class.pin]="pin" [class.last]="last" [class.best]="r.best">
        <td class="name"><app-poedb-link class="end" [name]="r.name" />
          <a [routerLink]="['/item', r.itemId]" [queryParams]="view.q()">{{ r.name }}</a>{{ ' ' }}
          @if (r.best) { <span class="tag best" appTerm="best">{{ t.best }}</span> }
          @if (pin) { <span class="tag" appTerm="anchor">{{ t.anchor }}</span> }
          @if (r.caveat) { <span class="caveat-tag" appTerm="caveat" [title]="r.caveat">{{ t.patch }}</span> }
          @if (r.movedSoFar !== null && r.movedSoFar !== undefined && (r.movedSoFar > 0.05 || r.movedSoFar < -0.05)) {
            <span class="tag" appTerm="movedSoFar" [title]="t.movedTip(r.movedSoFar | pct: 0)">{{ t.now }} {{ r.movedSoFar | pct: 0 }}</span>
          }
        </td>
        @if (vis().has('category')) { <td class="muted">{{ r.category }}</td> }
        @if (vis().has('worstNet')) { <td class="num" [class]="'num ws ' + sign(r.worstNet)">{{ r.worstNet | pct: 0 }}</td> }
        @if (vis().has('expected')) { <td class="num exp" [class]="'num exp ' + sign(r.expected)">{{ r.expected | pct: 0 }}</td> }
        @if (vis().has('vsDiv')) { <td class="num" [class]="'num div ' + sign(r.vsDiv)">{{ r.vsDiv | pct: 0 }}</td> }
        @if (vis().has('vsEx')) { <td class="num" [class]="sign(r.vsEx)">{{ r.vsEx | pct: 0 }}</td> }
        @if (vis().has('vsChaos')) { <td class="num" [class]="sign(r.vsChaos)">{{ r.vsChaos | pct: 0 }}</td> }
        @if (vis().has('vsBasket')) { <td class="num" [class]="sign(r.vsBasket)">{{ r.vsBasket | pct: 0 }}</td> }
        @if (vis().has('netVsDiv')) { <td class="num" [class]="sign(r.netVsDiv)">{{ r.netVsDiv | pct: 0 }}</td> }
        @if (vis().has('range')) { <td class="num muted">{{ r.loVsDiv | pct: 0 }} .. {{ r.hiVsDiv | pct: 0 }}</td> }
        @if (vis().has('n')) { <td class="num">{{ r.n }}</td> }
        @if (vis().has('agree')) {
          @if (isDivine(r)) {
            <td class="num agree muted" [title]="t.divineYardstick">—</td>
          } @else {
            <td class="num agree" [title]="t.beatTip(r.agree | share)">{{ r.agree | agree: r.n }}</td>
          }
        }
        @if (vis().has('vol24hDiv')) { <td class="num">{{ r.vol24hDiv | compact }}@if (!r.liquid) { <span class="tag thin" appTerm="thin">{{ t.thin }}</span> }</td> }
      </tr>
    </ng-template>
  `,
})
export class HoldPage {
  private readonly api = inject(ApiService);
  protected readonly view = inject(ViewService);
  protected readonly t = T;
  protected readonly sign = signClass;
  protected readonly headers = HOLD_COLS;
  protected readonly vis = inject(ColumnsService).visible('hold', HOLD_COLS);

  /** League, span and rules from the context bar (sent with every call). */
  protected readonly store = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.store(abortSignal) });
  protected readonly dto = computed(() => (this.store.hasValue() ? this.store.value() : null));

  protected readonly q = signal('');
  /** Safety first: the worst past league after costs. */
  protected readonly sort = new SortState<Col>('worstNet');

  protected readonly split = computed(() => pinAnchors(this.dto()?.rows ?? []));
  private readonly matching = computed(() => {
    const terms = searchTerms(this.q());
    return this.split().rest.filter((r) => matchesAll(terms, r.name, r.category));
  });
  /** Focus mode: thin markets and too little history hidden (the shared rules); anchors are pinned, never hidden. */
  private readonly filtered = computed(() => {
    const r = this.view.rules();
    if (!this.view.focus() || !r) return this.matching();
    return this.matching().filter((x) => x.liquid && (x.vol24hDiv ?? 0) >= r.minVolDiv && x.n >= r.minLeagues);
  });
  protected readonly focusHidden = computed(() => this.matching().length - this.filtered().length);
  protected readonly rest = this.sort.apply(this.filtered, ACCESSORS);

  protected isDivine(r: StoreRowDto): boolean { return r.anchor && r.name === ANCHOR_NAMES[0]; }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
}
