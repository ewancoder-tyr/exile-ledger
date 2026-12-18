import { matchesAll, searchTerms } from '../core/search';
import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { EventEffectDto, HoldDto, LongTermRowDto, PointDto, Segment } from '../api/types';
import { LeagueService } from '../core/league.service';
import { ViewService } from '../core/view.service';
import { ColDef, ColumnsComponent, ColumnsService, FocusNoteComponent } from '../shared/columns';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { Accessor, SortState } from '../core/sort';
import { COLORS, ChartComponent, ChartSpec, MarkerSpec } from '../shared/chart.component';
import { DataAgeComponent } from '../shared/data-age.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { O, THIRD, UNIT } from '../core/unit';
import { PriceTipDirective } from '../shared/price-tip.directive';

const T = dict({
  en: {
    title: (league: string) => `Long term · ${league}`,
    data: 'data',
    unvalidated: 'unvalidated',
    toHold: 'During the league: Where to hold →',
    readQ: 'Which assets keep their value in the permanent league?',
    read1: 'Returns of holding an item for the chosen horizon, over every start day in the history. The windows overlap heavily, so',
    read2: '(effective independent samples) is the real sample size and it is small: one permanent-league history is about two years. {U1} itself is not a perfect store of value, so results are shown in {O} and Chaos too. Descriptive, not a forecast.',
    horizon: 'Horizon',
    days: (h: number) => `${h}d`,
    segTip: 'permanent = since the first challenge league; all = including early access, when Standard was the fresh economy',
    seg: { permanent: 'permanent', all: 'all' } as Record<string, string>,
    hcsc: (hc: boolean) => `${hc ? 'hardcore' : 'softcore'} (follows the league in the context bar)`,
    search: 'Search',
    searchPh: 'item name',
    category: 'Category',
    all: 'all',
    searchHead: (q: string, h: number) => `“${q}” over ${h}d:`,
    kept: (n: number) => `${n} kept or gained value`,
    lost: (n: number) => `${n} lost value`,
    searchTail: '(median, in {U}) — full list in “All items” below.',
    empty: 'No long-term holding data yet. It needs months of permanent-league history in the backfill.',
    focusWhy: (vol: number) => `trading under ${vol} {U}/day, or nEff under 2 for this horizon`,
    stores: 'Stores of value',
    storesSub: (h: number) => `highest median {U} return over ${h}d`,
    bleeders: 'Value bleeders',
    bleedersSub: (h: number) => `lowest median {U} return over ${h}d`,
    eventsTitle: 'When a challenge league starts / ends',
    eventsSub: (league: string) => `effect on the item in ${league}`,
    noEvents: 'No league start/end events in the data yet.',
    rises: 'rises',
    falls: 'falls',
    item: 'Item',
    medianDiv: 'Median ({U})',
    range: 'Range',
    agree: 'Agree',
    events: 'Events',
    none: 'none',
    allItems: 'All items',
    allItemsSub: (n: number, h: number) => `${n} items · horizon ${h}d`,
    noItems: 'no items for this horizon and filter',
    divEx: 'Divine in Ex',
    calendar: (league: string) => `calendar time, ${league}`,
    leagueStart: 'challenge league start ·',
    leagueEnd: 'end',
    chaosDiv: 'Chaos per Divine',
    median: 'Median',
    medianNote: 'Median return in {Us} over the chosen horizon, across every start day.',
    p10Tip: 'bad case (10th percentile)',
    keptValue: 'Kept value',
    keptTip: 'share of windows that kept value in {U}',
    inEx: 'in {O}',
    exNote: 'Median return measured in {O1} Orbs: a check that {U1} itself was not the one moving.',
    nEffTip: 'effective independent samples',
    kindStart: 'Challenge league starts',
    kindEnd: 'Challenge league ends',
    markerEnd: (league: string) => `${league} end`,
    exPerDiv: 'Ex per Div',
    chaosPerDiv: 'Chaos per Div',
  },
  ru: {
    title: (league) => `Долгий срок · ${league}`,
    data: 'данные',
    unvalidated: 'не проверено',
    toHold: 'Во время лиги: Где хранить →',
    readQ: 'Какие активы сохраняют стоимость в постоянной лиге?',
    read1: 'Доходность хранения предмета на выбранный горизонт по каждому дню старта в истории. Окна сильно перекрываются, поэтому',
    read2: '(эффективное число независимых выборок) — настоящий размер выборки, и он маленький: история постоянной лиги — около двух лет. Сам {U1} — не идеальное средство сбережения, поэтому результаты показаны и в {O}, и в Chaos. Это описание, а не прогноз.',
    horizon: 'Горизонт',
    days: (h) => `${h}д`,
    segTip: 'постоянная = с первой временной лиги; все = включая ранний доступ, когда Standard был свежей экономикой',
    seg: { permanent: 'постоянная', all: 'все' },
    hcsc: (hc) => `${hc ? 'хардкор' : 'софткор'} (как лига в панели контекста)`,
    search: 'Поиск',
    searchPh: 'название предмета',
    category: 'Категория',
    all: 'все',
    searchHead: (q, h) => `«${q}» за ${h}д:`,
    kept: (n) => `${n} сохранили или выросли в цене`,
    lost: (n) => `${n} подешевели`,
    searchTail: '(медиана, в {U}) — полный список в «Все предметы» ниже.',
    empty: 'Пока нет данных о долгосрочном хранении. Нужны месяцы истории постоянной лиги в загрузке истории.',
    focusWhy: (vol) => `торги меньше ${vol} {U}/день или nEff меньше 2 для этого горизонта`,
    stores: 'Средства сбережения',
    storesSub: (h) => `самая высокая медианная доходность в {U} за ${h}д`,
    bleeders: 'Теряют стоимость',
    bleedersSub: (h) => `самая низкая медианная доходность в {U} за ${h}д`,
    eventsTitle: 'Когда временная лига начинается / заканчивается',
    eventsSub: (league) => `влияние на предмет в ${league}`,
    noEvents: 'В данных пока нет стартов/концов лиг.',
    rises: 'растут',
    falls: 'падают',
    item: 'Предмет',
    medianDiv: 'Медиана ({U})',
    range: 'Диапазон',
    agree: 'Согласны',
    events: 'События',
    none: 'нет',
    allItems: 'Все предметы',
    allItemsSub: (n, h) => `${n} ${plural(n, 'предмет', 'предмета', 'предметов')} · горизонт ${h}д`,
    noItems: 'нет предметов для этого горизонта и фильтра',
    divEx: 'Divine в Ex',
    calendar: (league) => `календарное время, ${league}`,
    leagueStart: 'старт временной лиги ·',
    leagueEnd: 'конец',
    chaosDiv: 'Chaos за Divine',
    median: 'Медиана',
    medianNote: 'Медианная доходность в {U1} за выбранный горизонт по каждому дню старта.',
    p10Tip: 'плохой случай (10-й перцентиль)',
    keptValue: 'Сохранил',
    keptTip: 'доля окон, в которых стоимость в {U} сохранилась',
    inEx: 'в {O}',
    exNote: 'Медианная доходность в {O1} Orb: проверка, что двигался не сам {U1}.',
    nEffTip: 'эффективное число независимых выборок',
    kindStart: 'Временная лига начинается',
    kindEnd: 'Временная лига заканчивается',
    markerEnd: (league) => `${league} конец`,
    exPerDiv: 'Ex за Div',
    chaosPerDiv: 'Chaos за Div',
  },
});

export interface LtRow { r: LongTermRowDto; h: HoldDto }
type Col = 'name' | 'category' | 'lastDiv' | 'vol' | 'medDiv' | 'p10' | 'p90' | 'hitDiv' | 'medEx' | 'hitEx' | 'medChaos'
  | 'windows' | 'nEff' | 'cagrDiv' | 'cagrEx' | 'annVol' | 'maxDd';
const ACC: Record<Col, Accessor<LtRow>> = {
  name: (x) => x.r.name, category: (x) => x.r.category, lastDiv: (x) => x.r.lastDiv, vol: (x) => x.r.medVolDivPerDay,
  medDiv: (x) => x.h.medDiv, p10: (x) => x.h.p10Div, p90: (x) => x.h.p90Div, hitDiv: (x) => x.h.hitDiv,
  medEx: (x) => x.h.medEx, hitEx: (x) => x.h.hitEx, medChaos: (x) => x.h.medChaos, windows: (x) => x.h.windows,
  nEff: (x) => x.h.nEff, cagrDiv: (x) => x.r.cagrDiv, cagrEx: (x) => x.r.cagrEx, annVol: (x) => x.r.annVol, maxDd: (x) => x.r.maxDrawdown,
};

@Component({
  selector: 'app-longterm-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, NgTemplateOutlet, ColumnsComponent, FocusNoteComponent, RouterLink, ChartComponent, DataAgeComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  template: `
    <div class="panel-head">
      <h1>{{ t.title(dto()?.league?.name ?? 'Standard') }}</h1>
      <app-data-age [label]="t.data" [hour]="dto()?.league?.lastHour" />
      <span class="label-tag" appTerm="unvalidated">{{ t.unvalidated }}</span>
      <a routerLink="/hold">{{ t.toHold }}</a>
    </div>
    <app-page-help key="longterm" />

    <div class="note" data-help="longterm.read">
      <strong>{{ t.readQ }}</strong>
      {{ t.read1 }} <em>nEff</em> {{ t.read2 }}
    </div>

    <div class="controls">
      <label data-help="longterm.horizon"><span appTerm="ltHorizon">{{ t.horizon }}</span>
        <div class="seg">
          @for (h of horizons(); track h) { <button [class.on]="horizon() === h" (click)="hSel.set(h)">{{ t.days(h) }}</button> }
        </div>
      </label>
      <div class="seg" appTerm="segment" data-help="longterm.segment" [title]="t.segTip">
        @for (s of segments(); track s) { <button [class.on]="segment() === s" (click)="segment.set(s)">{{ t.seg[s] ?? s }}</button> }
      </div>
      <span class="muted" appTerm="hcSc">{{ t.hcsc(hardcore()) }}</span>
      <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
      <label>{{ t.category }}
        <select (change)="cat.set(val($event))">
          <option value="" [selected]="cat() === ''">{{ t.all }}</option>
          @for (c of categories(); track c) { <option [value]="c" [selected]="cat() === c">{{ c }}</option> }
        </select>
      </label>
      <app-columns table="longterm" [defs]="headers" />
    </div>

    @if (q().trim()) {
      <div class="note search-summary">
        {{ t.searchHead(q().trim(), horizon()) }}
        <span class="up">{{ t.kept(rows().length - bleedersAll().length) }}</span> ·
        <span class="down">{{ t.lost(bleedersAll().length) }}</span> {{ t.searchTail }}
      </div>
    }
    <app-load-state [res]="longterm" [empty]="(dto()?.items?.length ?? 0) === 0"
      [emptyText]="t.empty">
      <ng-template>
        <app-focus-note [hidden]="focusHidden()" [why]="t.focusWhy(view.minVol())" />
        <div class="cols-2">
          <section class="panel" data-help="longterm.stores">
            <h2 class="up">{{ t.stores }} <span class="muted">{{ t.storesSub(horizon()) }}</span></h2>
            <ng-container *ngTemplateOutlet="list; context: { $implicit: stores() }" />
          </section>
          <section class="panel" data-help="longterm.bleeders">
            <h2 class="down">{{ t.bleeders }} <span class="muted">{{ t.bleedersSub(horizon()) }}</span></h2>
            <ng-container *ngTemplateOutlet="list; context: { $implicit: bleeders() }" />
          </section>
        </div>

        <section class="panel" data-help="longterm.events">
          <h2 appTerm="leagueEvent">{{ t.eventsTitle }} <span class="muted">{{ t.eventsSub(dto()?.league?.name ?? '') }}</span></h2>
          @if (eventKinds().length === 0) { <p class="muted">{{ t.noEvents }}</p> }
          <div class="cols-2">
            @for (k of eventKinds(); track k) {
              @for (dir of ['rise', 'fall']; track dir) {
                <div>
                  <h3>{{ kindLabel(k) }} — {{ dir === 'rise' ? t.rises : t.falls }}</h3>
                  <table class="grid compact">
                    <thead><tr><th>{{ t.item }}</th><th class="num" appTerm="median">{{ t.medianDiv }}</th><th class="num" appTerm="range">{{ t.range }}</th><th class="num" appTerm="agree">{{ t.agree }}</th><th class="num" appTerm="events">{{ t.events }}</th></tr></thead>
                    <tbody>
                      @for (e of eventRows(k, dir === 'rise'); track e.r.itemId) {
                        <tr>
                          <td class="name"><app-poedb-link class="end" [name]="e.r.name" /><a [routerLink]="['/item', e.r.itemId]" [queryParams]="{ league: dto()?.league?.id }">{{ e.r.name }}</a></td>
                          <td class="num" [class]="sign(e.e.medDiv)">{{ e.e.medDiv | pct }}</td>
                          <td class="num muted">{{ e.e.loDiv | pct: 0 }} .. {{ e.e.hiDiv | pct: 0 }}</td>
                          <td class="num">{{ e.e.agree | agree: e.e.events }}</td>
                          <td class="num">{{ e.e.events }}</td>
                        </tr>
                      } @empty { <tr><td colspan="5" class="muted">{{ t.none }}</td></tr> }
                    </tbody>
                  </table>
                </div>
              }
            }
          </div>
        </section>

        <section class="panel" data-help="longterm.all">
          <div class="panel-head"><h2>{{ t.allItems }}</h2><span class="muted mono">{{ t.allItemsSub(rows().length, horizon()) }}</span></div>
          <div class="table-wrap">
            <table class="grid">
              <thead><tr>
                @for (h of headers; track h.key) {
                  @if (vis().has(h.key)) {
                    <th class="sortable" [class.num]="h.num" [title]="h.tip ?? ''" [appTerm]="h.term" (click)="sort.toggle(h.key, h.num ? 'desc' : 'asc')">{{ h.label }} {{ sort.indicator(h.key) }}</th>
                  }
                }
              </tr></thead>
              <tbody>
                @for (x of sorted(); track x.r.itemId) {
                  <tr>
                    <td class="name"><app-poedb-link class="end" [name]="x.r.name" /><a [routerLink]="['/item', x.r.itemId]" [queryParams]="{ league: dto()?.league?.id }">{{ x.r.name }}</a></td>
                    @if (vis().has('category')) { <td class="muted">{{ x.r.category }}</td> }
                    @if (vis().has('lastDiv')) { <td class="num" [appPrice]="x.r.pricedInEx ? x.r.lastEx : x.r.lastDiv" [priceIn]="x.r.pricedInEx ? 'other' : unit">{{ (x.r.pricedInEx ? x.r.lastEx : x.r.lastDiv) | price }}{{ x.r.pricedInEx ? ' ' + other : '' }}</td> }
                    @if (vis().has('vol')) { <td class="num">{{ x.r.medVolDivPerDay | compact }}</td> }
                    @if (vis().has('medDiv')) { <td class="num" [class]="sign(x.h.medDiv)">{{ x.h.medDiv | pct }}</td> }
                    @if (vis().has('p10')) { <td class="num" [class]="sign(x.h.p10Div)">{{ x.h.p10Div | pct }}</td> }
                    @if (vis().has('p90')) { <td class="num" [class]="sign(x.h.p90Div)">{{ x.h.p90Div | pct }}</td> }
                    @if (vis().has('hitDiv')) { <td class="num">{{ x.h.hitDiv | share }}</td> }
                    @if (vis().has('medEx')) { <td class="num" [class]="sign(x.h.medEx)">{{ x.h.medEx | pct }}</td> }
                    @if (vis().has('hitEx')) { <td class="num">{{ x.h.hitEx | share }}</td> }
                    @if (vis().has('medChaos')) { <td class="num" [class]="sign(x.h.medChaos)">{{ x.h.medChaos | pct }}</td> }
                    @if (vis().has('windows')) { <td class="num">{{ x.h.windows }}</td> }
                    @if (vis().has('nEff')) { <td class="num">{{ x.h.nEff | fixed: 1 }}</td> }
                    @if (vis().has('cagrDiv')) { <td class="num" [class]="sign(x.r.cagrDiv)">{{ x.r.cagrDiv | pct }}</td> }
                    @if (vis().has('cagrEx')) { <td class="num" [class]="sign(x.r.cagrEx)">{{ x.r.cagrEx | pct }}</td> }
                    @if (vis().has('annVol')) { <td class="num">{{ x.r.annVol | pct: 0 }}</td> }
                    @if (vis().has('maxDd')) { <td class="num down">{{ x.r.maxDrawdown | pct: 0 }}</td> }
                  </tr>
                } @empty { <tr><td [attr.colspan]="vis().size" class="muted">{{ t.noItems }}</td></tr> }
              </tbody>
            </table>
          </div>
        </section>
      </ng-template>
    </app-load-state>

    <div class="cols-2">
      <section class="panel" data-help="longterm.divex">
        <div class="panel-head"><h2 appTerm="divEx">{{ t.divEx }} <span class="muted">{{ t.calendar(dto()?.league?.name ?? 'Standard') }}</span></h2>
          <span class="muted" appTerm="leagueEvent"><span class="up">▲</span> {{ t.leagueStart }} <span class="down">▼</span> {{ t.leagueEnd }}</span></div>
        <app-load-state [res]="divEx" [empty]="divExPts().length === 0"><ng-template>
          <app-chart [spec]="divExSpec()" [height]="280" />
        </ng-template></app-load-state>
      </section>
      <section class="panel">
        <div class="panel-head"><h2 appTerm="chaosDiv">{{ t.chaosDiv }}</h2></div>
        <app-load-state [res]="chaosDiv" [empty]="chaosDivPts().length === 0"><ng-template>
          <app-chart [spec]="chaosDivSpec()" [height]="280" />
        </ng-template></app-load-state>
      </section>
    </div>

    <ng-template #list let-rows>
      <table class="grid compact">
        <thead><tr><th>{{ t.item }}</th><th class="num" appTerm="median" [termNote]="t.medianNote">{{ t.median }}</th><th class="num" appTerm="p10" [title]="t.p10Tip">p10</th><th class="num" appTerm="hit" [title]="t.keptTip">{{ t.keptValue }}</th>
          <th class="num" appTerm="ex" [termNote]="t.exNote">{{ t.inEx }}</th><th class="num" appTerm="nEff" [title]="t.nEffTip">nEff</th></tr></thead>
        <tbody>
          @for (x of rows; track x.r.itemId) {
            <tr>
              <td class="name"><app-poedb-link class="end" [name]="x.r.name" /><a [routerLink]="['/item', x.r.itemId]" [queryParams]="{ league: dto()?.league?.id }">{{ x.r.name }}</a></td>
              <td class="num" [class]="sign(x.h.medDiv)">{{ x.h.medDiv | pct }}</td>
              <td class="num" [class]="sign(x.h.p10Div)">{{ x.h.p10Div | pct }}</td>
              <td class="num">{{ x.h.hitDiv | share }}</td>
              <td class="num" [class]="sign(x.h.medEx)">{{ x.h.medEx | pct }}</td>
              <td class="num">{{ x.h.nEff | fixed: 1 }}</td>
            </tr>
          } @empty { <tr><td colspan="6" class="muted">{{ t.none }}</td></tr> }
        </tbody>
      </table>
    </ng-template>
  `,
})
export class LongTermPage {
  protected readonly unit = UNIT;
  private readonly api = inject(ApiService);
  protected readonly leagues = inject(LeagueService);
  protected readonly view = inject(ViewService);
  protected readonly t = T;
  protected readonly sign = signClass;
  protected readonly other = O;

  /** Hardcore follows the league picked in the context bar. */
  protected readonly hardcore = computed(() => this.view.ctx()?.league?.hardcore ?? this.leagues.league()?.hardcore ?? false);
  protected readonly segment = signal<Segment>('permanent');
  protected readonly hSel = signal<number | null>(null);
  protected readonly cat = signal('');
  protected readonly q = signal('');

  protected readonly longterm = resource({
    params: () => ({ hc: this.hardcore(), seg: this.segment() }),
    loader: ({ params: p, abortSignal }) => this.api.longTerm(p.hc, p.seg, abortSignal),
  });
  protected readonly dto = computed(() => (this.longterm.hasValue() ? this.longterm.value() : null));
  private readonly standardId = computed(() => this.dto()?.league?.id ?? undefined);
  protected readonly divEx = resource({ params: this.standardId, loader: ({ params, abortSignal }) => this.api.index(params, 'div_ex', abortSignal) });
  protected readonly chaosDiv = resource({ params: this.standardId, loader: ({ params, abortSignal }) => this.api.index(params, 'chaos_div', abortSignal) });

  protected readonly horizons = computed(() => this.dto()?.horizons?.length ? this.dto()!.horizons : [30, 90, 180, 365]);
  protected readonly horizon = computed(() => {
    const hs = this.horizons(), sel = this.hSel();
    if (sel !== null && hs.includes(sel)) return sel;
    return hs.includes(180) ? 180 : hs[hs.length - 1];
  });
  protected readonly segments = computed<Segment[]>(() => {
    const s = (this.dto()?.segments ?? []).filter((x): x is Segment => x === 'permanent' || x === 'all');
    return s.length ? s : ['permanent', 'all'];
  });

  protected readonly categories = computed(() => [...new Set((this.dto()?.items ?? []).map((i) => i.category))].sort());
  private readonly matching = computed(() => {
    const cat = this.cat(), terms = searchTerms(this.q());
    return (this.dto()?.items ?? []).filter((i) => (!cat || i.category === cat) && matchesAll(terms, i.name, i.category));
  });
  /** Focus mode: markets under the shared liquidity line are hidden; Full shows all. */
  private readonly items = computed(() => {
    if (!this.view.focus() || !this.view.rules()) return this.matching();
    return this.matching().filter((i) => (i.medVolDivPerDay ?? 0) >= this.view.minVol());
  });
  private readonly allRows = computed<LtRow[]>(() => longTermRows(this.matching(), this.horizon()));
  /** Focus mode also drops rows with fewer than 2 effective samples for the horizon. */
  protected readonly rows = computed<LtRow[]>(() => {
    const rows = longTermRows(this.items(), this.horizon());
    return this.view.focus() ? rows.filter((x) => x.h.nEff >= MIN_NEFF) : rows;
  });
  protected readonly focusHidden = computed(() => this.allRows().length - this.rows().length);
  protected readonly stores = computed(() => this.rows().filter((x) => x.h.medDiv >= 0).sort((a, b) => b.h.medDiv - a.h.medDiv).slice(0, 15));
  protected readonly bleedersAll = computed(() => this.rows().filter((x) => x.h.medDiv < 0).sort((a, b) => a.h.medDiv - b.h.medDiv));
  protected readonly bleeders = computed(() => this.bleedersAll().slice(0, 15));
  protected readonly sort = new SortState<Col>('medDiv');
  protected readonly sorted = this.sort.apply(this.rows, ACC);

  protected readonly eventKinds = computed(() => [...new Set(this.items().flatMap((i) => i.events.map((e) => e.kind)))].sort());
  protected eventRows(kind: string, rise: boolean): { r: LongTermRowDto; e: EventEffectDto }[] {
    const out: { r: LongTermRowDto; e: EventEffectDto }[] = [];
    for (const r of this.items()) {
      const e = r.events.find((x) => x.kind === kind);
      if (e && (rise ? e.medDiv > 0 : e.medDiv < 0)) out.push({ r, e });
    }
    return out.sort((a, b) => (rise ? b.e.medDiv - a.e.medDiv : a.e.medDiv - b.e.medDiv)).slice(0, 10);
  }
  protected kindLabel(k: string): string {
    const s = k.toLowerCase();
    return s.includes('start') ? T.kindStart : s.includes('end') ? T.kindEnd : k;
  }

  private readonly markers = computed<MarkerSpec[]>(() => [
    ...(this.dto()?.leagueStarts ?? []).map((m) => ({ time: m.t, text: m.league, color: COLORS.up, position: 'belowBar' as const, shape: 'arrowUp' as const })),
    ...(this.dto()?.leagueEnds ?? []).map((m) => ({ time: m.t, text: T.markerEnd(m.league), color: COLORS.down, position: 'aboveBar' as const, shape: 'arrowDown' as const })),
  ]);
  protected readonly divExPts = computed(() => (this.divEx.hasValue() ? this.divEx.value() : []));
  protected readonly chaosDivPts = computed(() => (this.chaosDiv.hasValue() ? this.chaosDiv.value() : []));
  protected readonly divExSpec = computed(() => this.spec(this.divExPts(), T.exPerDiv, COLORS.ex));
  protected readonly chaosDivSpec = computed(() => this.spec(this.chaosDivPts(), T.chaosPerDiv, COLORS.chaos));
  private spec(pts: readonly PointDto[], title: string, color: string): ChartSpec {
    return { mode: 'calendar', series: [{ kind: 'line', title, color, data: pts.map((p) => ({ time: p.t, value: p.v })), markers: this.markers() }] };
  }

  protected readonly vis = inject(ColumnsService).visible('longterm', LT_COLS);
  protected readonly headers = LT_COLS;
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
}

const MIN_NEFF = 2;

function longTermRows(items: readonly LongTermRowDto[], hz: number): LtRow[] {
  const out: LtRow[] = [];
  for (const r of items) {
    const h = r.holds.find((x) => x.horizonD === hz);
    if (h) out.push({ r, h });
  }
  return out;
}

/** Columns of "All items". The detail ones (Ex, Chaos, windows, CAGR, volatility) start hidden in Focus mode. */
const LT_COLS: readonly (ColDef & { key: Col; num?: boolean; term?: string })[] = dict<readonly (ColDef & { key: Col; num?: boolean; term?: string })[]>({
  en: [
    { key: 'name', label: 'Item' }, { key: 'category', label: 'Category', noise: true },
    { key: 'lastDiv', term: 'lastPrice', label: 'Last price', num: true, tip: '{U} ({O} for items priced in {O})' },
    { key: 'vol', term: 'vol24h', label: 'Vol/day ({U})', num: true, tip: 'Median daily traded value' },
    { key: 'medDiv', term: 'median', label: 'Median ({U})', num: true }, { key: 'p10', term: 'p10', label: 'p10 bad', num: true }, { key: 'p90', term: 'p90', label: 'p90 good', num: true },
    { key: 'hitDiv', term: 'hit', label: 'Kept ({U})', num: true, tip: 'Share of windows that kept value in {U}' },
    { key: 'medEx', term: 'ex', label: 'Median ({O})', num: true, noise: true }, { key: 'hitEx', term: 'hit', label: 'Kept ({O})', num: true, noise: true },
    { key: 'medChaos', term: THIRD, label: 'Median ({T})', num: true, noise: true },
    { key: 'windows', term: 'windows', label: 'Windows', num: true, noise: true }, { key: 'nEff', term: 'nEff', label: 'nEff', num: true, tip: 'Effective independent samples' },
    { key: 'cagrDiv', term: 'cagr', label: 'CAGR {U}', num: true, noise: true }, { key: 'cagrEx', term: 'cagr', label: 'CAGR {O}', num: true, noise: true },
    { key: 'annVol', term: 'annVol', label: 'Ann. vol', num: true, noise: true }, { key: 'maxDd', term: 'maxDrawdown', label: 'Max DD', num: true, noise: true },
  ],
  ru: [
    { key: 'name', label: 'Предмет' }, { key: 'category', label: 'Категория', noise: true },
    { key: 'lastDiv', term: 'lastPrice', label: 'Последняя цена', num: true, tip: '{U} ({O} для предметов с ценой в {O})' },
    { key: 'vol', term: 'vol24h', label: 'Объём/день ({U})', num: true, tip: 'Медианный дневной объём торгов' },
    { key: 'medDiv', term: 'median', label: 'Медиана ({U})', num: true }, { key: 'p10', term: 'p10', label: 'p10 плохо', num: true }, { key: 'p90', term: 'p90', label: 'p90 хорошо', num: true },
    { key: 'hitDiv', term: 'hit', label: 'Сохранил ({U})', num: true, tip: 'Доля окон, в которых стоимость в {U} сохранилась' },
    { key: 'medEx', term: 'ex', label: 'Медиана ({O})', num: true, noise: true }, { key: 'hitEx', term: 'hit', label: 'Сохранил ({O})', num: true, noise: true },
    { key: 'medChaos', term: THIRD, label: 'Медиана ({T})', num: true, noise: true },
    { key: 'windows', term: 'windows', label: 'Окна', num: true, noise: true }, { key: 'nEff', term: 'nEff', label: 'nEff', num: true, tip: 'Эффективное число независимых выборок' },
    { key: 'cagrDiv', term: 'cagr', label: 'CAGR {U}', num: true, noise: true }, { key: 'cagrEx', term: 'cagr', label: 'CAGR {O}', num: true, noise: true },
    { key: 'annVol', term: 'annVol', label: 'Год. волат.', num: true, noise: true }, { key: 'maxDd', term: 'maxDrawdown', label: 'Макс. просадка', num: true, noise: true },
  ],
});
