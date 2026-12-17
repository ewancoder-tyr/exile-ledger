import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { ApiService } from '../api/api.service';
import { MOVER_WINDOWS, type CurveDto, type MoverWindow, type PointDto } from '../api/types';
import { LeagueService } from '../core/league.service';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { COLORS, ChartComponent, ChartSpec, SeriesSpec, TimeMode, ageTime, pastColor, tint } from '../shared/chart.component';
import { DataAgeComponent } from '../shared/data-age.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { MoversTableComponent } from '../shared/movers-table.component';
import { AdvicePanelComponent } from '../shared/advice-panel.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict } from '../core/i18n';
import { UNIT } from '../core/unit';

const T = dict({
  en: {
    title: 'Overview',
    leagueDay: 'league day',
    empty: 'No overview data yet for this league.',
    inUnit: 'in',
    exPerDiv: '(Exalted Orbs per Divine Orb)',
    chaosPerDiv: '(Chaos Orbs per Divine Orb)',
    ageNote: 'Lines every league up by days since its launch, with the past-league range as a band.',
    byAge: 'by league age',
    calendar: 'calendar time',
    noEnvelope: 'No past-league envelope yet (needs finished past leagues in the backfill).',
    bandNote: 'Shaded band: the range of past leagues on the same league day. Dashed line: their median.',
    bandLegend: 'band = past-league range, dashed = past-league median',
    activity: 'Activity',
    activitySub: 'traded value per hour ({U}) · active markets',
    movers: 'Movers',
    moversNote: (w: string, min: number) => `change = median price over the last 6h vs. around ${w} ago · gainers/losers need ≥ ${min} {U} traded per day and trades in ≥ ¼ of the hours`,
    gainers: 'Top gainers',
    losers: 'Top losers',
    volume: 'Volume leaders',
    descriptive: 'Descriptive only, not a recommendation.',
    current: 'current',
    tradedPerHour: 'traded value / hour ({U})',
    activeMarkets: 'active markets',
    pastRange: 'past-league range',
    pastMedian: 'past median',
    now: 'now',
    win: (w: string) => w,
  },
  ru: {
    title: 'Обзор',
    leagueDay: 'день лиги',
    empty: 'Для этой лиги пока нет данных обзора.',
    inUnit: 'в',
    exPerDiv: '(Exalted Orb за Divine Orb)',
    chaosPerDiv: '(Chaos Orb за Divine Orb)',
    ageNote: 'Выравнивает все лиги по дням от старта; диапазон прошлых лиг показан полосой.',
    byAge: 'по дню лиги',
    calendar: 'по календарю',
    noEnvelope: 'Диапазона прошлых лиг пока нет (нужны завершённые прошлые лиги в загруженной истории).',
    bandNote: 'Закрашенная полоса: диапазон прошлых лиг в тот же день лиги. Пунктир: их медиана.',
    bandLegend: 'полоса = диапазон прошлых лиг, пунктир = медиана прошлых лиг',
    activity: 'Активность',
    activitySub: 'оборот в час ({U}) · активные рынки',
    movers: 'Движения цен',
    moversNote: (w, min) => `изменение = медианная цена за последние 6ч против цены примерно ${w} назад · для роста/падения нужен оборот ≥ ${min} {U} в день и сделки в ≥ ¼ часов`,
    gainers: 'Лидеры роста',
    losers: 'Лидеры падения',
    volume: 'Лидеры по объёму',
    descriptive: 'Только описание, не рекомендация.',
    current: 'текущая',
    tradedPerHour: 'оборот / час ({U})',
    activeMarkets: 'активные рынки',
    pastRange: 'диапазон прошлых лиг',
    pastMedian: 'прошлая медиана',
    now: 'сейчас',
    win: (w) => w.replace(/h$/, 'ч').replace(/d$/, 'д'),
  },
});


@Component({
  selector: 'app-overview-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AdvicePanelComponent, ChartComponent, DataAgeComponent, LoadStateComponent, MoversTableComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  template: `
    <div class="panel-head">
      <h1>{{ t.title }} · {{ leagues.league()?.name ?? '…' }}</h1>
      <app-data-age label="stats" [hour]="ov()?.asOf" />
      @if (ov()?.ageHours !== null && ov()?.ageHours !== undefined) {
        <span class="muted mono" appTerm="leagueDay">{{ t.leagueDay }} {{ (ov()!.ageHours! / 24).toFixed(1) }}</span>
      }
    </div>
    <app-page-help key="overview" />

    <app-load-state [res]="overview" [empty]="!ov()?.anchors?.length" [emptyText]="t.empty"><ng-template>
      <div class="anchors" data-help="overview.anchors">
        @for (a of ov()!.anchors; track $index) {
          <div class="anchor">
            <div class="k" appTerm="anchor">{{ a.name }} <span class="muted">{{ t.inUnit }} {{ a.unit }}</span></div>
            <div class="v">{{ a.value | price }}</div>
            <div class="c" [class]="sign(a.chg24h)" appTerm="chg">{{ a.chg24h | pct }} <span class="muted">24h</span></div>
          </div>
        }
      </div>
    </ng-template></app-load-state>

    <app-advice-panel data-help="overview.advice" />

    <section class="panel" data-help="overview.divex">
      <div class="panel-head">
        <h2 appTerm="divEx">Div:Ex <span class="muted">{{ t.exPerDiv }}</span></h2>
        <div class="seg" data-help="overview.mode">
          <button [class.on]="mode() === 'age'" (click)="mode.set('age')" appTerm="leagueDay" [termNote]="t.ageNote">{{ t.byAge }}</button>
          <button [class.on]="mode() === 'calendar'" (click)="mode.set('calendar')">{{ t.calendar }}</button>
        </div>
        @if (mode() === 'age') {
          @if (!hasEnvelope(curveDivEx.value())) {
            <span class="muted">{{ t.noEnvelope }}</span>
          } @else {
            <span class="muted" appTerm="prior" [termNote]="t.bandNote">{{ t.bandLegend }}</span>
          }
        }
      </div>
      <app-load-state [res]="mode() === 'age' ? curveDivEx : indexDivEx"><ng-template>
        <app-chart [spec]="divExSpec()" [height]="340" />
      </ng-template></app-load-state>
    </section>

    <div class="cols-2">
      <section class="panel">
        <div class="panel-head"><h2 appTerm="chaosDiv">Chaos:Div <span class="muted">{{ t.chaosPerDiv }}</span></h2></div>
        <app-load-state [res]="mode() === 'age' ? curveChaosDiv : indexChaosDiv"><ng-template>
          <app-chart [spec]="chaosDivSpec()" [height]="260" />
        </ng-template></app-load-state>
      </section>
      <section class="panel" data-help="overview.activity">
        <div class="panel-head"><h2 appTerm="activity">{{ t.activity }}</h2><span class="muted">{{ t.activitySub }}</span></div>
        <app-load-state [res]="volume"><ng-template>
          <app-chart [spec]="activitySpec()" [height]="260" />
        </ng-template></app-load-state>
      </section>
    </div>

    <div class="panel-head movers-head">
      <h2 appTerm="movers">{{ t.movers }}</h2>
      <div class="seg" data-help="overview.window">
        @for (w of windows; track w) {
          <button [class.on]="window() === w" (click)="window.set(w)">{{ t.win(w) }}</button>
        }
      </div>
      <span class="muted">{{ t.moversNote(t.win(window()), minVol()) }}</span>
    </div>
    <div class="cols-3" data-help="overview.movers">
      <section class="panel">
        <h2>{{ t.gainers }} <span class="muted">{{ t.win(window()) }}</span></h2>
        <app-load-state [res]="overview"><ng-template><app-movers-table [rows]="ov()!.gainers" [window]="t.win(window())" [leagueId]="leagues.leagueId()" /></ng-template></app-load-state>
      </section>
      <section class="panel">
        <h2>{{ t.losers }} <span class="muted">{{ t.win(window()) }}</span></h2>
        <app-load-state [res]="overview"><ng-template><app-movers-table [rows]="ov()!.losers" [window]="t.win(window())" [leagueId]="leagues.leagueId()" /></ng-template></app-load-state>
      </section>
      <section class="panel">
        <h2>{{ t.volume }} <span class="muted">{{ t.win(window()) }}</span></h2>
        <app-load-state [res]="overview"><ng-template><app-movers-table [rows]="ov()!.volumeLeaders" [window]="t.win(window())" [leagueId]="leagues.leagueId()" /></ng-template></app-load-state>
      </section>
    </div>
    <p class="muted">{{ t.descriptive }}</p>
  `,
})
export class OverviewPage {
  private readonly api = inject(ApiService);
  protected readonly leagues = inject(LeagueService);
  protected readonly mode = signal<TimeMode>('age');
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly minVol = computed(() => Math.round(this.ov()?.minVolDivPerDay ?? 5));
  protected readonly windows = MOVER_WINDOWS;
  protected readonly window = signal<MoverWindow>('24h');

  private readonly id = () => this.leagues.leagueId() ?? undefined;
  private readonly idIf = (m: TimeMode) => () => (this.mode() === m ? this.id() : undefined);

  protected readonly overview = resource({
    params: () => { const id = this.id(); return id === undefined ? undefined : { id, window: this.window() }; },
    loader: ({ params, abortSignal }) => this.api.overview(params.id, params.window, abortSignal),
  });
  protected readonly ov = computed(() => (this.overview.hasValue() ? this.overview.value() : null));

  protected readonly curveDivEx = resource({ params: this.idIf('age'), loader: ({ params, abortSignal }) => this.api.curve(params, 'div_ex', abortSignal) });
  protected readonly curveChaosDiv = resource({ params: this.idIf('age'), loader: ({ params, abortSignal }) => this.api.curve(params, 'chaos_div', abortSignal) });
  protected readonly indexDivEx = resource({ params: this.idIf('calendar'), loader: ({ params, abortSignal }) => this.api.index(params, 'div_ex', abortSignal) });
  protected readonly indexChaosDiv = resource({ params: this.idIf('calendar'), loader: ({ params, abortSignal }) => this.api.index(params, 'chaos_div', abortSignal) });
  protected readonly volume = resource({ params: this.id, loader: ({ params, abortSignal }) => this.api.index(params, `volume_${UNIT}`, abortSignal) });
  protected readonly markets = resource({ params: this.id, loader: ({ params, abortSignal }) => this.api.index(params, 'markets_active', abortSignal) });

  protected hasEnvelope(c: CurveDto | null | undefined): boolean {
    return !!c && (c.envelope.length > 0 || c.pastLeagues.length > 0);
  }

  protected readonly divExSpec = computed<ChartSpec>(() =>
    this.mode() === 'age'
      ? curveSpec(this.curveDivEx.hasValue() ? this.curveDivEx.value() : null, this.leagues.league()?.name ?? T.current, COLORS.ex)
      : calendarSpec(this.indexDivEx.hasValue() ? this.indexDivEx.value() : [], 'Div:Ex', COLORS.ex));

  protected readonly chaosDivSpec = computed<ChartSpec>(() =>
    this.mode() === 'age'
      ? curveSpec(this.curveChaosDiv.hasValue() ? this.curveChaosDiv.value() : null, this.leagues.league()?.name ?? T.current, COLORS.chaos)
      : calendarSpec(this.indexChaosDiv.hasValue() ? this.indexChaosDiv.value() : [], 'Chaos:Div', COLORS.chaos));

  protected readonly activitySpec = computed<ChartSpec>(() => ({
    mode: 'calendar',
    paneStretch: [2, 1],
    series: [
      { kind: 'histogram', title: T.tradedPerHour, color: tint(COLORS.div, 0.6), format: 'compact',
        data: toLine(this.volume.hasValue() ? this.volume.value() : []) },
      { kind: 'line', title: T.activeMarkets, color: COLORS.ex, width: 1, pane: 1, format: 'fixed',
        data: toLine(this.markets.hasValue() ? this.markets.value() : []) },
    ],
  }));
}

const toLine = (pts: readonly PointDto[]) => pts.map((p) => ({ time: p.t, value: p.v }));

function calendarSpec(pts: readonly PointDto[], title: string, color: string): ChartSpec {
  return { mode: 'calendar', series: [{ kind: 'line', title, color, data: toLine(pts) }] };
}

/** League-age chart: past-league band + median, past leagues faint, current league on top. */
export function curveSpec(c: CurveDto | null, currentName: string, color: string): ChartSpec {
  if (!c) return { mode: 'age', series: [] };
  const series: SeriesSpec[] = [];
  if (c.envelope.length) {
    series.push({ kind: 'band', title: T.pastRange, color: COLORS.band, data: c.envelope.map((e) => ({ time: ageTime(e.ageH), lo: e.lo, hi: e.hi })) });
  }
  c.pastLeagues.forEach((l, i) =>
    series.push({ kind: 'line', title: l.league, color: tint(pastColor(i), 0.45), width: 1, lastValue: false,
      data: l.points.map((p) => ({ time: ageTime(p.t), value: p.v })) }));
  if (c.envelope.length) {
    series.push({ kind: 'line', title: T.pastMedian, color: COLORS.div, width: 1, dashed: true, lastValue: false,
      data: c.envelope.map((e) => ({ time: ageTime(e.ageH), value: e.median })) });
  }
  const cur = c.current.map((p) => ({ time: ageTime(p.t), value: p.v }));
  const last = cur[cur.length - 1];
  series.push({ kind: 'line', title: currentName, color, width: 2, data: cur,
    markers: last ? [{ time: last.time, text: T.now, color, position: 'aboveBar', shape: 'arrowDown' }] : [] });
  return { mode: 'age', series };
}
