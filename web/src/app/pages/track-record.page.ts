import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { ApiService } from '../api/api.service';
import { ViewService } from '../core/view.service';
import type { AccuracyDto, BacktestMode } from '../api/types';
import { fmtDate, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { CAUTION, bandRange, bandSentence, rate, smallSample, spanLabel } from '../shared/accuracy';
import { RouterLink } from '@angular/router';
import { LoadStateComponent } from '../shared/load-state.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    kindCurrency: 'Currency exchange',
    kindUnique: 'Uniques — asking prices',
    widens: (to: string, band: string) => ` By ${to} it widens to ${band}.`,
    title: 'Track record',
    sub: "how far to trust the site's predictions",
    empty: 'No backtest has been computed yet.',
    checked: (n: number) => `Past leagues checked (${n}):`,
    computed: (d: string) => `Computed ${d}.`,
    wide: 'The bands are wide.',
    treatPre: 'Treat an expected move as',
    treatStrong: 'direction + rough size, not a price target',
    treatPost: '; the direction is the part that held up.',
    modeAria: 'Backtest mode',
    loo: 'other leagues (loo)',
    forward: 'earlier leagues only (forward)',
    looNote: 'loo: each past league predicted from all the other past leagues (most data, the closest match to how 1.0 is predicted).',
    forwardNote: 'forward: each league predicted only from leagues that started before it (what we would really have known; fewer leagues).',
    startNote: "Show only spans that start in this phase; the 'all' row sums them.",
    startingAt: 'starting at',
    uniqueNote: 'poe2scout asking prices, not sold prices; no buy/sell picks are made from them',
    thSpan: 'Span',
    thDirection: 'Direction right', thDirectionTip: 'Share of predictions whose direction (up or down vs Divines) was right',
    thConfident: 'Confident right', thConfidentTip: 'The same, for the confident predictions (most leagues agreeing) that the advice acts on',
    thBand: '80% band', thBandTip: '80% of outcomes landed in this range relative to the predicted price (actual ÷ predicted − 1)',
    thCoverage: 'In past range', thCoverageTip: "Share of outcomes inside the past leagues' own lowest..highest",
    thBuy: 'Buy picks', thBuyTip: 'Buy picks that paid off after costs · median gain · worst',
    thSell: 'Sell picks', thSellTip: 'Sell picks that were right (the price fell) · median saved',
    thHold: 'Hold switches', thHoldTip: '"Hold X instead of Divines" calls that beat holding Divines, after costs',
    thChecked: 'Checked', thCheckedTip: 'Predictions checked · past leagues',
    fewChecks: 'few checks', fewChecksTip: 'Few leagues or few predictions: the rates can move a lot',
    worst: 'worst',
    saved: 'saved',
    of: (wins: number, n: number) => `${wins} of ${n}`,
    uniqueFoot: 'Uniques mostly fall early in a league, so "right" is easy there; the band is what tells you how far to trust a size.',
    hover: 'Hover a row for the full sentence. Each item page has its own track record.',
    feeds1: 'These rates stand behind the expected moves on ',
    today: 'Today',
    feeds2: ', the verdicts on ',
    decide: 'Decide',
    feeds3: ', the spans on ',
    plan: 'Plan ahead',
    feeds4: ' and the hold calls on ',
    hold: 'Where to hold',
    feeds5: ': each of those shows a "Track record" line that links back here.',
  },
  ru: {
    kindCurrency: 'Биржа валют',
    kindUnique: 'Уникальные — запрашиваемые цены',
    widens: (to, band) => ` К ${to} он расширяется до ${band}.`,
    title: 'Точность',
    sub: 'насколько можно верить прогнозам сайта',
    empty: 'Бэктест ещё не посчитан.',
    checked: (n) => `Проверено прошлых лиг (${n}):`,
    computed: (d) => `Посчитано ${d}.`,
    wide: 'Диапазоны широкие.',
    treatPre: 'Считайте ожидаемое движение',
    treatStrong: 'направлением и примерным размером, а не целевой ценой',
    treatPost: '; надёжным оказалось именно направление.',
    modeAria: 'Режим бэктеста',
    loo: 'другие лиги (loo)',
    forward: 'только более ранние лиги (вперёд)',
    looNote: 'loo: каждая прошлая лига предсказана по всем остальным прошлым лигам (больше всего данных, ближе всего к тому, как предсказывается 1.0).',
    forwardNote: 'вперёд: каждая лига предсказана только по лигам, начавшимся раньше неё (то, что мы действительно знали бы; лиг меньше).',
    startNote: 'Показывать только периоды, начинающиеся в этой фазе; строка «все периоды» суммирует их.',
    startingAt: 'начиная с',
    uniqueNote: 'запрашиваемые цены poe2scout, а не цены продаж; советов купить/продать по ним не даётся',
    thSpan: 'Период',
    thDirection: 'Направление верно', thDirectionTip: 'Доля прогнозов, чьё направление (вверх или вниз относительно Divine) оказалось верным',
    thConfident: 'Уверенно верно', thConfidentTip: 'То же для уверенных прогнозов (согласно большинство лиг), по которым даются советы',
    thBand: '80% диапазон', thBandTip: '80% исходов попали в этот диапазон относительно предсказанной цены (факт ÷ прогноз − 1)',
    thCoverage: 'В прошлом диапазоне', thCoverageTip: 'Доля исходов внутри минимума..максимума самих прошлых лиг',
    thBuy: 'Покупки', thBuyTip: 'Советы купить, окупившиеся после издержек · медианная прибыль · худший',
    thSell: 'Продажи', thSellTip: 'Верные советы продать (цена упала) · медианная экономия',
    thHold: 'Смены хранения', thHoldTip: 'Советы «держать X вместо Divine», оказавшиеся лучше хранения Divine, после издержек',
    thChecked: 'Проверено', thCheckedTip: 'Проверено прогнозов · прошлых лиг',
    fewChecks: 'мало проверок', fewChecksTip: 'Мало лиг или мало прогнозов: доли могут сильно меняться',
    worst: 'худший',
    saved: 'экономия',
    of: (wins, n) => `${wins} из ${n}`,
    uniqueFoot: 'Уникальные в основном дешевеют в начале лиги, так что «угадать» там легко; насколько верить размеру, говорит диапазон.',
    hover: 'Наведите на строку, чтобы увидеть полное предложение. На странице каждого предмета есть своя точность.',
    feeds1: 'На этих долях держатся ожидаемые движения в «',
    today: 'Сегодня',
    feeds2: '», вердикты в «',
    decide: 'Решить',
    feeds3: '», периоды в «',
    plan: 'План',
    feeds4: '» и советы по хранению в «',
    hold: 'Где хранить',
    feeds5: '»: на каждой из этих страниц есть строка «Точность» со ссылкой сюда.',
  },
});

export interface KindTable { kind: string; title: string; rows: AccuracyDto[]; picks: boolean; holds: boolean }

const KINDS: readonly { kind: string; title: string }[] = [
  { kind: 'currency', title: T.kindCurrency },
  { kind: 'unique', title: T.kindUnique },
];

/** Starting phases in the order the API lists them ('all' left out). */
export function startPhases(spans: readonly AccuracyDto[]): string[] {
  return [...new Set(spans.filter((s) => s.from !== 'all').map((s) => s.from))];
}

/** One table per kind: the spans from `from` in API order, then the all-spans row. Pick columns only where any pick exists. */
export function kindTables(spans: readonly AccuracyDto[], mode: string, from: string): KindTable[] {
  return KINDS.map(({ kind, title }) => {
    const mine = spans.filter((s) => s.kind === kind && s.mode === mode);
    const rows = [...mine.filter((s) => s.from === from), ...mine.filter((s) => s.from === 'all')];
    return { kind, title, rows, picks: rows.some((r) => r.buys > 0 || r.sells > 0), holds: rows.some((r) => r.holdSwitches > 0) };
  }).filter((t) => t.rows.length > 0);
}

/** "80% of past predictions like this (day 0–3 → day 3–7) landed between …; by day 60–120: -91%…+907%." */
export function bandHeadline(rows: readonly AccuracyDto[]): string | null {
  const ok = rows.filter((r) => r.from !== 'all' && bandRange(r) && !smallSample(r));
  if (!ok.length) return null;
  const first = ok[0], last = ok[ok.length - 1];
  return bandSentence(first) + (last !== first ? T.widens(last.to, bandRange(last)!) : '');
}

@Component({
  selector: 'app-track-record-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LoadStateComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .lead { font-size: .875rem; line-height: 1.5; color: var(--heading); }
    .wide { border-left-color: var(--warn); }
    .wide strong { color: var(--warn); }
    tr.all td { border-top: 1px solid var(--rule); font-weight: 600; }
    td.span { color: var(--heading); }
    .few { color: var(--warn); margin-left: 4px; }
    .sub { color: var(--muted); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}</span>
    </div>
    <app-page-help key="track-record" />

    <app-load-state [res]="backtest" [empty]="!dto()?.spans?.length" [emptyText]="t.empty"><ng-template>
      @let d = dto()!;
      <section class="panel" data-help="track-record.method">
        <p class="lead">{{ d.method }}</p>
        <p class="muted">{{ t.checked(d.leagues.length) }} {{ d.leagues.join(', ') }}.
          @if (d.computedAt) { {{ t.computed(when(d.computedAt)) }} }</p>
      </section>

      @if (headline(); as h) {
        <div class="note wide" data-help="track-record.headline">
          <strong>{{ t.wide }}</strong> {{ h }}
          {{ t.treatPre }} <strong>{{ t.treatStrong }}</strong>{{ t.treatPost }}
        </div>
      }

      <div class="controls">
        <div class="seg" role="group" [attr.aria-label]="t.modeAria" data-help="track-record.mode">
          <button [class.on]="mode() === 'loo'" (click)="mode.set('loo')" appTerm="loo">{{ t.loo }}</button>
          <button [class.on]="mode() === 'forward'" (click)="mode.set('forward')" appTerm="forward">{{ t.forward }}</button>
        </div>
        <span class="muted">{{ mode() === 'loo' ? t.looNote : t.forwardNote }}</span>
        <label data-help="track-record.start"><span appTerm="phase" [termNote]="t.startNote">{{ t.startingAt }}</span>
          <select (change)="from.set($any($event.target).value)">
            @for (p of starts(); track p) { <option [value]="p" [selected]="p === fromPhase()">{{ p }}</option> }
          </select>
        </label>
      </div>

      @for (tb of tables(); track tb.kind) {
        <section class="panel" [attr.data-help]="tb.kind === 'unique' ? 'track-record.unique' : 'track-record.currency'">
          <div class="panel-head"><h2>{{ tb.title }}</h2>
            @if (tb.kind === 'unique') { <span class="muted">{{ t.uniqueNote }}</span> }
          </div>
          <div class="table-wrap">
            <table class="grid">
              <thead><tr>
                <th>{{ t.thSpan }}</th>
                <th class="num" appTerm="directionRight" [title]="t.thDirectionTip">{{ t.thDirection }}</th>
                <th class="num" appTerm="confidentRight" [title]="t.thConfidentTip">{{ t.thConfident }}</th>
                <th class="num" appTerm="band80" [title]="t.thBandTip">{{ t.thBand }}</th>
                <th class="num" appTerm="coverage" [title]="t.thCoverageTip">{{ t.thCoverage }}</th>
                @if (tb.picks) {
                  <th class="num" appTerm="buyPicks" [title]="t.thBuyTip">{{ t.thBuy }}</th>
                  <th class="num" appTerm="sellPicks" [title]="t.thSellTip">{{ t.thSell }}</th>
                }
                @if (tb.holds) { <th class="num" appTerm="holdSwitches" [title]="t.thHoldTip">{{ t.thHold }}</th> }
                <th class="num" appTerm="checked" [title]="t.thCheckedTip">{{ t.thChecked }}</th>
              </tr></thead>
              <tbody>
                @for (r of tb.rows; track r.from + r.to) {
                  <tr [class.all]="r.from === 'all'" [title]="r.summary">
                    <td class="span">{{ label(r) }}@if (small(r)) { <span class="few" appTerm="fewChecks" [title]="t.fewChecksTip">{{ t.fewChecks }}</span> }</td>
                    <td class="num">{{ rate(r.directionHit, r.predictions) }}</td>
                    <td class="num">{{ rate(r.confidentHit, r.confident) }}</td>
                    <td class="num">{{ band(r) ?? '—' }}</td>
                    <td class="num">{{ r.coverage | share }}</td>
                    @if (tb.picks) {
                      <td class="num">@if (r.buys) { {{ rate(r.buyHit, r.buys) }}
                        <span class="sub">· <span [class]="sign(r.buyMedianGain)">{{ r.buyMedianGain | pct: 0 }}</span> · {{ t.worst }} <span [class]="sign(r.buyWorstGain)">{{ r.buyWorstGain | pct: 0 }}</span></span> } @else { — }</td>
                      <td class="num">@if (r.sells) { {{ rate(r.sellHit, r.sells) }}
                        <span class="sub">· {{ t.saved }} {{ r.sellMedianSaved | pct: 0 }}</span> } @else { — }</td>
                    }
                    @if (tb.holds) {
                      <td class="num">@if (r.holdSwitches) { {{ t.of(r.holdSwitchWins, r.holdSwitches) }}
                        @if (r.holdSwitchMedianNet !== null) { <span class="sub">· <span [class]="sign(r.holdSwitchMedianNet)">{{ r.holdSwitchMedianNet | pct: 0 }}</span></span> } } @else { — }</td>
                    }
                    <td class="num muted">{{ r.predictions | int }} · {{ r.leagues }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (tb.kind === 'unique') {
            <p class="muted">{{ t.uniqueFoot }}</p>
          }
        </section>
      }
      <p class="muted">{{ caution }} {{ t.hover }}</p>
      <p class="muted" data-help="track-record.feeds">{{ t.feeds1 }}<a routerLink="/">{{ t.today }}</a>{{ t.feeds2 }}<a
        routerLink="/decide">{{ t.decide }}</a>{{ t.feeds3 }}<a routerLink="/plan">{{ t.plan }}</a>{{ t.feeds4 }}<a
        routerLink="/hold">{{ t.hold }}</a>{{ t.feeds5 }}</p>
    </ng-template></app-load-state>
  `,
})
export class TrackRecordPage {
  private readonly api = inject(ApiService);
  protected readonly t = T;
  protected readonly sign = signClass;
  protected readonly rate = rate;
  protected readonly caution = CAUTION;

  protected readonly mode = signal<BacktestMode>('loo');
  protected readonly from = signal<string | null>(null);

  protected readonly backtest = resource({ loader: ({ abortSignal }) => this.api.backtest(abortSignal) });
  protected readonly dto = computed(() => (this.backtest.hasValue() ? this.backtest.value() : null));
  protected readonly starts = computed(() => startPhases(this.dto()?.spans ?? []));
  private readonly view = inject(ViewService);
  /** Default: the phase the context bar's span starts in (now, unless picked), when the backtest has it. */
  protected readonly fromPhase = computed(() => {
    const picked = this.from();
    if (picked !== null) return picked;
    const ctx = this.view.ctx();
    const label = ctx?.phases.find((p) => p.index === ctx.fromPhase)?.label;
    return label && this.starts().includes(label) ? label : this.starts()[0] ?? 'all';
  });
  protected readonly tables = computed(() => kindTables(this.dto()?.spans ?? [], this.mode(), this.fromPhase()));
  /** Plain-words headline: the band of the nearest currency span, and how wide it gets by the furthest well-sampled one. */
  protected readonly headline = computed(() => bandHeadline(this.tables().find((t) => t.kind === 'currency')?.rows ?? []));

  protected label(r: AccuracyDto): string { return spanLabel(r); }
  protected band(r: AccuracyDto): string | null { return bandRange(r); }
  protected small(r: AccuracyDto): boolean { return smallSample(r); }
  protected when(t: number): string { return fmtDate(t); }
}
