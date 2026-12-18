import { matchesAll, searchTerms } from '../core/search';
import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { LifecycleRowDto, PhaseLevelDto, PhaseMoveDto } from '../api/types';
import { ANCHOR_NAMES } from '../core/anchors';
import { LeagueService } from '../core/league.service';
import { ViewService } from '../core/view.service';
import { ColDef, ColumnsComponent, ColumnsService, FocusNoteComponent } from '../shared/columns';
import { fmtFixed, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { bandRange, findSpan, withBand } from '../shared/accuracy';
import { AccuracyNoteComponent } from '../shared/accuracy-note.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { O, U, UNIT } from '../core/unit';
import { PriceTipDirective } from '../shared/price-tip.directive';

export interface PlanRow { item: LifecycleRowDto; move: PhaseMoveDto; level: PhaseLevelDto | null; primary: number }

/** Columns of the move tables. Expected is the headline (the same number every page shows); the rest is detail. */
export const PLAN_COLS: readonly ColDef[] = dict<readonly ColDef[]>({
  en: [
    { key: 'expected', label: 'Expected', tip: 'Median move against holding {Us}, pulled towards 0 for few or disagreeing leagues, after the round-trip cost: the same number Decide, Today and Where to hold show' },
    { key: 'conf', label: 'Confidence', tip: 'high: 4+ leagues, 80%+ agree · medium: 3+ leagues, 60%+ agree · low: less' },
    { key: 'median', label: 'Median', noise: true, tip: 'Raw median return in {U} ({O} for items priced in {O}), before costs' },
    { key: 'ex', label: 'in {O}', noise: true, tip: 'The same median move, measured in {O1} Orbs' },
    { key: 'range', label: 'Range', noise: true, tip: 'Worst..best league, in {U}' },
    { key: 'agree', label: 'Agree', noise: true, tip: 'Leagues agreeing with the median\'s direction' },
    { key: 'then', label: 'Price then', noise: true, tip: 'Median price in the span\'s first phase' },
  ],
  ru: [
    { key: 'expected', label: 'Ожидаемое', tip: 'Медианное движение против хранения {U1}, притянутое к 0 при малом числе лиг или их несогласии, после стоимости перехода туда и обратно: то же число, что показывают «Решить», «Сегодня» и «Где хранить»' },
    { key: 'conf', label: 'Уверенность', tip: 'высокая: 4+ лиги, согласны 80%+ · средняя: 3+ лиги, согласны 60%+ · низкая: меньше' },
    { key: 'median', label: 'Медиана', noise: true, tip: 'Сырая медианная доходность в {U} (в {O} для предметов с ценой в {O}), до издержек' },
    { key: 'ex', label: 'в {O}', noise: true, tip: 'То же медианное движение, измеренное в {O1} Orb' },
    { key: 'range', label: 'Диапазон', noise: true, tip: 'Худшая..лучшая лига, в {U}' },
    { key: 'agree', label: 'Согласны', noise: true, tip: 'Лиги, согласные с направлением медианы' },
    { key: 'then', label: 'Цена тогда', noise: true, tip: 'Медианная цена в первой фазе периода' },
  ],
});

const T = dict({
  en: {
    title: 'Plan ahead',
    currentLeague: (name: string, day: string, phase: string) => `current league ${name} is on day ${day} (${phase})`,
    noCurrent: 'no current league detected',
    howTo: 'How to read this.',
    basedOn: (n: number) => `Based on ${n} past league(s)`,
    smallSample: 'Small sample; past leagues are priors, not forecasts. 1.0 is free-to-play with a new player base.',
    checkedRange: (r: string) => `Checked on past leagues for this span: 80% of outcomes landed ${r} of the predicted price, so read a median as direction and rough size, not a target.`,
    unvalidated: 'Unvalidated for this span.',
    movesPre: 'Moves are median returns',
    movesEm: 'in {U1} Orbs',
    movesPost: 'from one league-age phase to a later one ({O} shown alongside).',
    exRow: 'Exalted Orb row:',
    exRowText: 'if Ex loses value in Div between your phases, that is the "convert spare Ex to Div" signal: hold Divines, not Exalts, over that stretch.',
    expected: 'Expected',
    expectedText: 'is the headline and the sort: the same number Decide, Today and Where to hold show for an item over the same span. For one verdict per item, uniques included, see',
    decide: 'Decide',
    span: 'span',
    hardcore: 'hardcore',
    softcore: 'softcore',
    changeBoth: 'change both in the context bar above',
    search: 'Search',
    searchPh: 'item name, e.g. essence haste',
    category: 'Category',
    all: 'all',
    inBuy: (n: number) => `${n} in Buy / hold`,
    inSell: (n: number) => `${n} in Sell now`,
    noHistory: (n: number) => `${n} matching item(s) with no history for this phase pair`,
    empty: 'No past-league lifecycle data yet. It appears once finished challenge leagues are in the backfill.',
    holdUntil: '"Hold until" must be a later phase than "I am at".',
    measured: 'Measured against holding {Us} ({U1} = 0%). Expected is after the round-trip cost; Median and Range are before it. \'Buy / hold\' means it historically beat holding {Us} over this span — not that you should convert all your {Us}; see',
    whereToHold: 'Where to hold',
    refTitle: 'Reference: the three currencies over this span',
    refSub: 'same measure; {U1} = 0%',
    focusWhy: (leagues: number, vol: number) => `fewer than ${leagues} past leagues or trading under ${vol} {U}/day`,
    buyTitle: 'Buy / hold now — historically rose by then',
    buySub: '· best Expected first',
    sellTitle: 'Sell now — historically fell by then',
    sellSub: '· biggest expected loss first',
    heatmap: 'Lifecycle heatmap',
    heatSub: "index 100 = the item's own median over that league; cell = median across leagues",
    scaleNote: 'Red ≤50: half its league median; grey 100: typical; green ≥200: double. Outlined cell: its peak phase.',
    peak: 'peak',
    rows: 'rows',
    top: (n: number) => `top ${n}`,
    itemByLiq: 'Item (by liquidity)',
    cellTip: (name: string, phase: string, med: string, lo: string, hi: string, n: number) => `${name} · ${phase}: median ${med}, range ${lo}–${hi}, n=${n}`,
    noData: 'no data',
    item: 'Item',
    medianTip: 'Raw median return in {U} ({O} for items priced in {O}), before costs',
    exNote: 'The same median move, measured in Exalted Orbs.',
    rangeTip: 'Worst..best league, in {U}',
    thenTip: "Median price in the span's first phase",
    excluded: (n: number) => `${n} league(s) left out for suspect data`,
    rangeDivOnly: 'the API gives the worst..best range in {U} only',
    agreeTip: (share: string) => `share of leagues agreeing with the median sign: ${share}`,
    leagues: 'leagues',
    nothing: 'nothing for this phase pair and filter',
    medianBandTip: 'Median return in {U} ({O} for items priced in {O})',
    conf: { high: 'high', medium: 'medium', low: 'low' } as Record<string, string>,
  },
  ru: {
    title: 'План',
    currentLeague: (name, day, phase) => `текущая лига ${name}, день ${day} (${phase})`,
    noCurrent: 'текущая лига не найдена',
    howTo: 'Как это читать.',
    basedOn: (n) => `По ${n} ${plural(n, 'прошлой лиге', 'прошлым лигам', 'прошлым лигам')}`,
    smallSample: 'Выборка маленькая; прошлые лиги — это приоры, а не прогнозы. 1.0 бесплатна, и игроки будут новые.',
    checkedRange: (r) => `Проверено на прошлых лигах для этого периода: 80% исходов попали в ${r} от предсказанной цены, так что читайте медиану как направление и примерный размер, а не как цель.`,
    unvalidated: 'Для этого периода не проверено.',
    movesPre: 'Движения — это медианная доходность',
    movesEm: 'в {U1} Orb',
    movesPost: 'от одной фазы лиги к более поздней ({O} рядом).',
    exRow: 'Строка Exalted Orb:',
    exRowText: 'если Ex дешевеет в Div между вашими фазами, это сигнал «обменять лишние Ex на Div»: на этом отрезке держите Divine, а не Exalted.',
    expected: 'Ожидаемое',
    expectedText: '— главное число и сортировка: то же число, что «Решить», «Сегодня» и «Где хранить» показывают для предмета за тот же период. Один вердикт на каждый предмет, включая уникальные, — на странице',
    decide: 'Решить',
    span: 'период',
    hardcore: 'хардкор',
    softcore: 'софткор',
    changeBoth: 'оба меняются в панели контекста выше',
    search: 'Поиск',
    searchPh: 'название предмета, напр. essence haste',
    category: 'Категория',
    all: 'все',
    inBuy: (n) => `${n} в «Купить / держать»`,
    inSell: (n) => `${n} в «Продать сейчас»`,
    noHistory: (n) => `${n} ${plural(n, 'подходящий предмет', 'подходящих предмета', 'подходящих предметов')} без истории для этой пары фаз`,
    empty: 'Пока нет данных о жизненном цикле в прошлых лигах. Они появятся, когда завершённые временные лиги попадут в загрузку истории.',
    holdUntil: '«Держать до» должно быть более поздней фазой, чем «Я сейчас на».',
    measured: 'Измерено против хранения {U1} ({U1} = 0%). Ожидаемое — после стоимости перехода туда и обратно; медиана и диапазон — до неё. «Купить / держать» значит, что исторически это было лучше хранения {U1} за этот период, — а не что нужно обменять все ваши {U1}; см.',
    whereToHold: 'Где хранить',
    refTitle: 'Ориентир: три валюты за этот период',
    refSub: 'та же мера; {U1} = 0%',
    focusWhy: (leagues, vol) => `меньше ${leagues} ${plural(leagues, 'прошлой лиги', 'прошлых лиг', 'прошлых лиг')} или торги меньше ${vol} {U}/день`,
    buyTitle: 'Купить / держать сейчас — исторически росло к тому времени',
    buySub: '· сначала лучшее Ожидаемое',
    sellTitle: 'Продать сейчас — исторически падало к тому времени',
    sellSub: '· сначала самый большой ожидаемый убыток',
    heatmap: 'Тепловая карта жизненного цикла',
    heatSub: 'индекс 100 = собственная медиана предмета за ту лигу; ячейка = медиана по лигам',
    scaleNote: 'Красный ≤50: половина медианы по лиге; серый 100: обычно; зелёный ≥200: вдвое выше. Ячейка в рамке: фаза пика.',
    peak: 'пик',
    rows: 'строк',
    top: (n) => `топ ${n}`,
    itemByLiq: 'Предмет (по ликвидности)',
    cellTip: (name, phase, med, lo, hi, n) => `${name} · ${phase}: медиана ${med}, диапазон ${lo}–${hi}, n=${n}`,
    noData: 'нет данных',
    item: 'Предмет',
    medianTip: 'Сырая медианная доходность в {U} (в {O} для предметов с ценой в {O}), до издержек',
    exNote: 'То же медианное движение, измеренное в Exalted Orb.',
    rangeTip: 'Худшая..лучшая лига, в {U}',
    thenTip: 'Медианная цена в первой фазе периода',
    excluded: (n) => `${n} ${plural(n, 'лига исключена', 'лиги исключены', 'лиг исключены')} из-за подозрительных данных`,
    rangeDivOnly: 'API даёт диапазон худшая..лучшая только в {U}',
    agreeTip: (share) => `доля лиг, согласных со знаком медианы: ${share}`,
    leagues: 'лиг',
    nothing: 'ничего для этой пары фаз и фильтра',
    medianBandTip: 'Медианная доходность в {U} (в {O} для предметов с ценой в {O})',
    conf: { high: 'высокая', medium: 'средняя', low: 'низкая' },
  },
});

@Component({
  selector: 'app-plan-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, NgTemplateOutlet, RouterLink, AccuracyNoteComponent, ColumnsComponent, FocusNoteComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .hm { border-collapse: collapse; font: .6875rem var(--mono); }
    .hm th, .hm td { padding: 3px 6px; text-align: center; border: 1px solid var(--bg); }
    .hm th { color: var(--muted); font-weight: 500; position: sticky; top: 0; background: var(--panel-2); }
    .hm td.name { text-align: left; font-family: var(--sans); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hm td.cell { min-width: 64px; color: #fff; }
    .hm td.peak { outline: 2px solid var(--accent); outline-offset: -2px; }
    .hm th.cur { color: var(--accent); }
    .scale { display: inline-flex; align-items: center; gap: 6px; font: .6875rem var(--mono); }
    .scale i { display: inline-block; width: 22px; height: 10px; }
    .ref tr.pin td { background: var(--panel-2); }
    .ref .table-wrap { max-height: none; }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      @if (dto(); as d) {
        @if (d.currentLeague) {
          <span class="badge info">{{ t.currentLeague(d.currentLeague, (d.currentAgeDays | fixed: 0), phaseLabel(d.currentPhase)) }}</span>
        } @else { <span class="muted">{{ t.noCurrent }}</span> }
      }
      <app-accuracy-note data-help="plan.accuracy" [acc]="accuracy()" />
    </div>
    <app-page-help key="plan" />

    <div class="note" data-help="plan.read">
      <strong>{{ t.howTo }}</strong>
      {{ t.basedOn(dto()?.leagues?.length ?? 0) }}{{ dto()?.leagues?.length ? ': ' + dto()!.leagues.join(', ') : '' }}.
      {{ t.smallSample }}
      @if (range(); as r) { {{ t.checkedRange(r) }} } @else { {{ t.unvalidated }} }
      {{ t.movesPre }} <em>{{ t.movesEm }}</em> {{ t.movesPost }}
      <br />
      <strong>{{ t.exRow }}</strong> {{ t.exRowText }}
      <br />
      <strong appTerm="expected">{{ t.expected }}</strong> {{ t.expectedText }} <a routerLink="/decide">{{ t.decide }}</a>.
    </div>

    <div class="controls">
      <span data-help="plan.span"><span appTerm="phase">{{ t.span }}</span> <strong class="mono">{{ phaseLabel(fromPhase()) }} → {{ phaseLabel(toPhase()) }}</strong>
        <span class="muted">· {{ hardcore() ? t.hardcore : t.softcore }} · {{ t.changeBoth }}</span></span>
      <label data-help="plan.search">{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
      <label>{{ t.category }}
        <select (change)="cat.set(val($event))">
          <option value="" [selected]="cat() === ''">{{ t.all }}</option>
          @for (c of categories(); track c) { <option [value]="c" [selected]="cat() === c">{{ c }}</option> }
        </select>
      </label>
      <app-columns table="plan" [defs]="cols" />
    </div>
    @if (q().trim()) {
      <div class="note search-summary">
        “{{ q().trim() }}”, {{ phaseLabel(fromPhase()) }} → {{ phaseLabel(toPhase()) }}:
        <span class="up">{{ t.inBuy(buy().length) }}</span> ·
        <span class="down">{{ t.inSell(sell().length) }}</span>
        @if (noMove().length) {
          · <span class="muted" [title]="noMove().join(', ')">{{ t.noHistory(noMove().length) }}
          ({{ noMove().slice(0, 4).join(', ') }}{{ noMove().length > 4 ? ', …' : '' }})</span>
        }
      </div>
    }

    <app-load-state [res]="lifecycle" [empty]="(dto()?.items?.length ?? 0) === 0"
      [emptyText]="t.empty">
      <ng-template>
        @if (toPhase() <= fromPhase()) {
          <div class="note">{{ t.holdUntil }}</div>
        }
        <div class="note info measured">
          {{ t.measured }} <a routerLink="/hold">{{ t.whereToHold }}</a>.
        </div>
        @if (reference().length) {
          <section class="panel ref" data-help="plan.reference">
            <h2>{{ t.refTitle }} <span class="muted">{{ t.refSub }}</span></h2>
            <ng-container *ngTemplateOutlet="moves; context: { $implicit: reference(), ref: true }" />
          </section>
        }
        <app-focus-note [hidden]="focusHidden()" [why]="t.focusWhy(view.rules()?.minLeagues ?? 3, view.minVol())" />
        <div class="cols-2">
          <section class="panel" data-help="plan.buy">
            <h2 class="up">{{ t.buyTitle }} <span class="muted">{{ t.buySub }}</span></h2>
            <ng-container *ngTemplateOutlet="moves; context: { $implicit: buy() }" />
          </section>
          <section class="panel" data-help="plan.sell">
            <h2 class="down">{{ t.sellTitle }} <span class="muted">{{ t.sellSub }}</span></h2>
            <ng-container *ngTemplateOutlet="moves; context: { $implicit: sell() }" />
          </section>
        </div>

        <section class="panel" data-help="plan.heatmap">
          <div class="panel-head">
            <h2 appTerm="heatmap">{{ t.heatmap }}</h2>
            <span class="muted">{{ t.heatSub }}</span>
            <span class="scale" appTerm="index" [termNote]="t.scaleNote"><i style="background: rgb(190,60,60)"></i>≤50 <i style="background: rgb(70,70,78)"></i>100 <i style="background: rgb(40,125,62)"></i>≥200 · <span style="outline: 2px solid var(--accent)">&nbsp;{{ t.peak }}&nbsp;</span></span>
            <label class="muted">{{ t.rows }} <select (change)="topN.set(+val($event))">
              @for (n of [30, 60, 120, 100000]; track n) { <option [value]="n" [selected]="topN() === n">{{ n > 1000 ? t.all : t.top(n) }}</option> }
            </select></label>
          </div>
          <div class="table-wrap">
            <table class="hm">
              <thead><tr><th>{{ t.itemByLiq }}</th>
                @for (p of phases(); track p.index) { <th [class.cur]="p.index === dto()?.currentPhase">{{ p.label }}</th> }
              </tr></thead>
              <tbody>
                @for (it of heat(); track it.itemId) {
                  <tr>
                    <td class="name"><app-poedb-link class="end" [name]="it.name" /><a [routerLink]="['/item', it.itemId]" [queryParams]="view.q()">{{ it.name }}</a></td>
                    @for (p of phases(); track p.index) {
                      @let lv = levelOf(it, p.index);
                      <td class="cell" [class.peak]="it.peakPhase === p.index" [style.background]="heatColor(lv?.medianIdx)"
                        [title]="lv ? t.cellTip(it.name, p.label, fixed(lv.medianIdx), fixed(lv.loIdx), fixed(lv.hiIdx), lv.n) : t.noData">
                        {{ lv ? fixed(lv.medianIdx) : '' }}
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      </ng-template>
    </app-load-state>

    <ng-template #moves let-rows let-ref="ref">
      <div class="table-wrap">
        <table class="grid">
          <thead><tr>
            <th>{{ t.item }}</th>
            @if (vis().has('expected')) { <th class="num" appTerm="expected" [title]="medianTip()">{{ t.expected }}</th> }
            @if (vis().has('conf')) { <th appTerm="confidence">{{ cols[1].label }}</th> }
            @if (vis().has('median')) { <th class="num" appTerm="median" [title]="t.medianTip">{{ cols[2].label }}</th> }
            @if (vis().has('ex')) { <th class="num" appTerm="ex" [termNote]="t.exNote">{{ cols[3].label }}</th> }
            @if (vis().has('range')) { <th class="num" appTerm="range" [title]="t.rangeTip">{{ cols[4].label }}</th> }
            @if (vis().has('agree')) { <th class="num" appTerm="agree">{{ cols[5].label }}</th> }
            @if (vis().has('then')) { <th class="num" appTerm="priceThen" [title]="t.thenTip">{{ cols[6].label }}</th> }
          </tr></thead>
          <tbody>
            @for (r of rows; track r.item.itemId) {
              <tr [class.pin]="ref">
                <td class="name"><a [routerLink]="['/item', r.item.itemId]" [queryParams]="view.q()">{{ r.item.name }}</a><app-poedb-link [name]="r.item.name" />
                  <span class="muted"> {{ r.item.category }}</span>
                  @if (r.move.excluded > 0) { <span class="badge warn" appTerm="excluded" [title]="t.excluded(r.move.excluded)">!</span> }</td>
                @if (vis().has('expected')) { <td class="num exp" [class]="'num exp ' + sign(r.move.expected)"><strong>{{ r.move.expected | pct: 0 }}</strong></td> }
                @if (vis().has('conf')) { <td class="muted">{{ t.conf[r.move.confidence] ?? r.move.confidence }}</td> }
                @if (vis().has('median')) { <td class="num" [class]="sign(r.primary)">{{ r.primary | pct: 0 }}{{ r.item.pricedInEx && !ref ? ' (' + o + ')' : '' }}</td> }
                @if (vis().has('ex')) { <td class="num" [class]="sign(r.move.medianEx)">{{ r.move.medianEx | pct: 0 }}</td> }
                @if (vis().has('range')) {
                  @if (r.item.pricedInEx && !ref) {
                    <td class="num muted" [title]="t.rangeDivOnly">—</td>
                  } @else {
                    <td class="num muted">{{ r.move.loDiv | pct: 0 }} .. {{ r.move.hiDiv | pct: 0 }}</td>
                  }
                }
                @if (vis().has('agree')) { <td class="num" [title]="t.agreeTip(r.move.agree | share)">{{ r.move.agree | agree: r.move.n }} {{ t.leagues }}</td> }
                @if (vis().has('then')) { <td class="num" [appPrice]="r.item.pricedInEx ? r.level?.medianEx : r.level?.medianDiv" [priceIn]="r.item.pricedInEx ? 'other' : unit">{{ (r.item.pricedInEx ? r.level?.medianEx : r.level?.medianDiv) | price }} {{ r.item.pricedInEx ? o : u }}</td> }
              </tr>
            } @empty {
              <tr><td [attr.colspan]="vis().size + 1" class="muted">{{ t.nothing }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>
  `,
})
export class PlanPage {
  protected readonly unit = UNIT;
  private readonly api = inject(ApiService);
  protected readonly leagues = inject(LeagueService);
  protected readonly view = inject(ViewService);
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
  protected readonly cols = PLAN_COLS;
  protected readonly vis = inject(ColumnsService).visible('plan', PLAN_COLS);
  protected readonly sign = signClass;
  protected readonly fixed = (v: number) => fmtFixed(v, 0);

  /** Hardcore follows the league picked in the context bar. */
  protected readonly hardcore = computed(() => this.view.ctx()?.league?.hardcore ?? this.leagues.league()?.hardcore ?? false);
  protected readonly cat = signal('');
  protected readonly topN = signal(60);
  protected readonly q = signal('');

  protected readonly lifecycle = resource({ params: () => this.hardcore(), loader: ({ params, abortSignal }) => this.api.lifecycle(params, abortSignal) });
  protected readonly dto = computed(() => (this.lifecycle.hasValue() ? this.lifecycle.value() : null));
  protected readonly phases = computed(() => this.dto()?.phases ?? []);

  /** The span from the context bar (now → your horizon by default); a horizon inside this phase measures to the next one. */
  protected readonly fromPhase = computed(() => this.view.ctx()?.fromPhase ?? this.dto()?.currentPhase ?? 0);
  protected readonly toPhase = computed(() => {
    const last = Math.max(0, this.phases().length - 1);
    const t = this.view.ctx()?.toPhase;
    return t !== null && t !== undefined && t > this.fromPhase() ? t : Math.min(this.fromPhase() + 1, last);
  });

  /** Track record for the selected phase pair (currency, other-leagues backtest): a lookup by the phase labels. */
  private readonly backtest = resource({ loader: ({ abortSignal }) => this.api.backtest(abortSignal) });
  protected readonly accuracy = computed(() => findSpan(this.backtest.hasValue() ? this.backtest.value().spans : [], 'currency', 'loo',
    this.phaseLabel(this.fromPhase()), this.phaseLabel(this.toPhase())));
  protected readonly range = computed(() => bandRange(this.accuracy()));
  protected readonly medianTip = computed(() => withBand(T.medianBandTip, this.accuracy()));

  protected readonly categories = computed(() => [...new Set((this.dto()?.items ?? []).map((i) => i.category))].sort());
  private readonly matching = computed(() => {
    const cat = this.cat(), terms = searchTerms(this.q());
    return (this.dto()?.items ?? []).filter((i) => (!cat || i.category === cat) && matchesAll(terms, i.name, i.category));
  });
  /** Focus mode: thin markets (under the rules' liquidity line) are hidden; Full shows everything. */
  private readonly filtered = computed(() => {
    const r = this.view.rules();
    if (!this.view.focus() || !r) return this.matching();
    return this.matching().filter((i) => (i.typicalVolDivPerDay ?? 0) >= this.view.minVol());
  });

  /** Divine, Exalted and Chaos, measured in Div (Divine = 0%), pinned above the lists whatever the filters. */
  protected readonly reference = computed<PlanRow[]>(() => referenceRows(this.dto()?.items ?? [], this.fromPhase(), this.toPhase()));
  private readonly allRows = computed<PlanRow[]>(() =>
    planRows(this.matching().filter((i) => !ANCHOR_NAMES.includes(i.name)), this.fromPhase(), this.toPhase()));
  /** Focus mode also hides moves with fewer past leagues than the rules need. */
  private readonly rows = computed<PlanRow[]>(() => {
    const r = this.view.rules();
    const shown = new Set(this.filtered().map((i) => i.itemId));
    return this.allRows().filter((x) => shown.has(x.item.itemId) && (!this.view.focus() || !r || x.move.n >= r.minLeagues));
  });
  protected readonly focusHidden = computed(() => this.allRows().length - this.rows().length);
  /** Split and ranked by Expected, the shared headline. */
  protected readonly buy = computed(() => splitByExpected(this.rows()).buy);
  protected readonly sell = computed(() => splitByExpected(this.rows()).sell);

  /** Search matches that have no move for the selected phase pair (so appear in neither column). */
  protected readonly noMove = computed(() => {
    const shown = new Set(this.rows().map((r) => r.item.itemId));
    return this.filtered().filter((i) => !shown.has(i.itemId) && !ANCHOR_NAMES.includes(i.name)).map((i) => i.name);
  });

  protected readonly heat = computed(() =>
    [...this.filtered()]
      .sort((a, b) => (b.typicalVolDivPerDay ?? 0) - (a.typicalVolDivPerDay ?? 0))
      .slice(0, this.topN()));

  protected phaseLabel(i: number | null | undefined): string {
    return this.phases().find((p) => p.index === i)?.label ?? '—';
  }
  protected levelOf(it: LifecycleRowDto, phase: number): PhaseLevelDto | undefined {
    return it.levels.find((l) => l.phase === phase);
  }
  protected heatColor(idx: number | null | undefined): string {
    return heatColor(idx);
  }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
}

/** Buy / hold: Expected above 0, best first. Sell now: below 0, biggest loss first. */
export function splitByExpected(rows: readonly PlanRow[]): { buy: PlanRow[]; sell: PlanRow[] } {
  return {
    // Ties (big moves share the clamped Expected) break on the raw median, the same order Decide uses.
    buy: rows.filter((r) => r.move.expected > 0).sort((a, b) => b.move.expected - a.move.expected || b.move.medianDiv - a.move.medianDiv),
    sell: rows.filter((r) => r.move.expected < 0).sort((a, b) => a.move.expected - b.move.expected || a.move.medianDiv - b.move.medianDiv),
  };
}

/** Anchor rows for a phase pair, all measured in Div (so the Divine shows 0%); anchors without a move are left out. */
export function referenceRows(items: readonly LifecycleRowDto[], from: number, to: number): PlanRow[] {
  if (to <= from) return [];
  const out: PlanRow[] = [];
  for (const name of ANCHOR_NAMES) {
    const item = items.find((i) => i.name === name);
    const move = item?.moves.find((m) => m.from === from && m.to === to);
    if (!item || !move || typeof move.medianDiv !== 'number') continue;
    out.push({ item, move, level: item.levels.find((l) => l.phase === from) ?? null, primary: move.medianDiv });
  }
  return out;
}

/** Moves for a phase pair. Items priced in Ex (the Divine) are ranked by their Ex move. */
export function planRows(items: readonly LifecycleRowDto[], from: number, to: number): PlanRow[] {
  if (to <= from) return [];
  const out: PlanRow[] = [];
  for (const item of items) {
    const move = item.moves.find((m) => m.from === from && m.to === to);
    if (!move) continue;
    const primary = item.pricedInEx ? move.medianEx : move.medianDiv;
    if (typeof primary !== 'number' || !Number.isFinite(primary)) continue;
    out.push({ item, move, level: item.levels.find((l) => l.phase === from) ?? null, primary });
  }
  return out;
}

/** Diverging colour on a log scale: 50 or below = red, 100 = neutral grey, 200 or above = green. */
export function heatColor(idx: number | null | undefined): string {
  if (typeof idx !== 'number' || !Number.isFinite(idx) || idx <= 0) return 'transparent';
  const x = Math.max(-1, Math.min(1, Math.log2(idx / 100)));
  const n = [70, 70, 78];
  const end = x < 0 ? [190, 60, 60] : [40, 125, 62]; // both ends keep white text at 4.5:1 or better
  const a = Math.abs(x);
  const c = n.map((v, i) => Math.round(v + (end[i] - v) * a));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
