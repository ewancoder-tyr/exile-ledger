import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import {
  AreaSeries, CandlestickSeries, HistogramSeries, IChartApi, LineSeries, LineStyle, LogicalRange,
  SeriesMarker, Time, UTCTimestamp, createChart, createSeriesMarkers,
} from 'lightweight-charts';
import { DensityService } from '../core/density.service';
import { ThemeService } from '../core/theme.service';
import { fmtCompact, fmtFixed, fmtPrice, TZ } from '../core/format';
import { COLORS, ChartTheme, readChartTheme, themeOptions } from './chart-theme';
import { RU, dict } from '../core/i18n';

const T = dict({
  en: {
    d: 'd', h: 'h', day: 'day', empty: 'no data yet', reset: 'reset zoom',
    resetTip: 'Show everything again (or double-click the chart). Zoom: mouse wheel, or drag with the right mouse button',
  },
  ru: {
    d: 'д', h: 'ч', day: 'день', empty: 'данных пока нет', reset: 'сбросить масштаб',
    resetTip: 'Показать всё снова (или дважды щёлкните по графику). Масштаб: колесо мыши или протяжка правой кнопкой мыши',
  },
});

export { COLORS, pastColor, tint } from './chart-theme';

// One reusable wrapper around TradingView Lightweight Charts. Pages describe what to draw with a
// ChartSpec; this component only draws it. Times are unix seconds (calendar mode) or synthetic
// timestamps produced by ageTime() (league-age mode, hours) or dayTime() (league-day mode).
// Colours may be theme tokens (chart-theme.ts); the chart redraws in the new colours when the theme changes.

export type TimeMode = 'calendar' | 'age' | 'day';
export type ValueFormat = 'price' | 'compact' | 'fixed' | 'mult';
export interface LinePt { time: number; value: number }
export interface CandlePt { time: number; open: number; high: number; low: number; close: number }
export interface BandPt { time: number; lo: number; hi: number }
export interface MarkerSpec { time: number; text: string; color: string; position?: 'aboveBar' | 'belowBar'; shape?: 'arrowDown' | 'arrowUp' | 'circle' | 'square' }
/** A vertical rule across the main pane at `time` (snapped to the nearest bar), labelled at the top. */
export interface VLineSpec { time: number; label: string; color: string; dashed?: boolean }

/** gaps: points with a NaN value become empty slots, so missing days keep their width instead of closing up. */
interface Common { title?: string; legend?: boolean; pane?: number; format?: ValueFormat; gaps?: boolean }
export type SeriesSpec =
  | (Common & { kind: 'line'; data: LinePt[]; color: string; width?: 1 | 2 | 3 | 4; dashed?: boolean; markers?: MarkerSpec[]; lastValue?: boolean })
  | (Common & { kind: 'candles'; data: CandlePt[] })
  | (Common & { kind: 'histogram'; data: LinePt[]; color: string })
  | (Common & { kind: 'band'; data: BandPt[]; color: string });

export interface ChartSpec {
  mode: TimeMode;
  series: SeriesSpec[];
  /** Relative pane sizes, e.g. [3, 1, 1]. */
  paneStretch?: number[];
  vlines?: VLineSpec[];
}

export const MONO = "ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', Menlo, Consolas, monospace";

/** Synthetic time for league age: 2000-01-01 + ageH hours, so day ticks fall on whole league days. */
const AGE_BASE = 946684800;
export const ageTime = (ageH: number): number => AGE_BASE + ageH * 3600;
/** Synthetic time for a league day (fractional days allowed), for TimeMode 'day'. */
export const dayTime = (day: number): number => AGE_BASE + Math.round(day * 86400);
export const timeDay = (t: number): number => (t - AGE_BASE) / 86400;
const ageLabel = (t: number, withHours: boolean): string => {
  const h = Math.round((t - AGE_BASE) / 3600);
  const d = Math.floor(h / 24);
  return withHours ? `${T.d}${d} +${h - d * 24}${T.h}` : `${T.d}${d}`;
};
export const dayLabel = (t: number, precise = false): string => {
  const d = timeDay(t);
  return precise && Math.abs(d - Math.round(d)) > 0.05 ? `${T.day} ${d.toFixed(1)}` : `${T.day} ${Math.round(d)}`;
};

// Month names follow the page language; the day-month-year order and 24h clock stay the same.
const LOCALE = RU ? 'ru-RU' : 'en-GB';
const tbTick = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: 'numeric', month: 'short' });
const tbTickTime = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tbTickYear = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, year: 'numeric', month: 'short' });
const tbFull = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const fmtMult = (v: number): string => `×${v >= 10 ? v.toFixed(1) : v.toFixed(2)}`;
const formatter = (f: ValueFormat | undefined) => (v: number) =>
  f === 'compact' ? fmtCompact(v) : f === 'fixed' ? fmtFixed(v, 1) : f === 'mult' ? fmtMult(v) : fmtPrice(v);

/** Sort by time, drop non-finite values and duplicate times (keeps the last). */
export function clean<T extends { time: number }>(data: readonly T[], ok: (p: T) => boolean): T[] {
  const sorted = data.filter((p) => Number.isFinite(p.time) && ok(p)).sort((a, b) => a.time - b.time);
  const out: T[] = [];
  for (const p of sorted) {
    if (out.length && out[out.length - 1].time === p.time) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

/** Line/histogram data for Lightweight Charts; with `gaps`, NaN points become whitespace (an empty slot). */
function withGaps(s: { data: LinePt[]; gaps?: boolean }, finite: LinePt[]): ({ time: UTCTimestamp; value: number } | { time: UTCTimestamp })[] {
  const pts = s.gaps ? clean(s.data, () => true) : finite;
  return pts.map((p) => (Number.isFinite(p.value) ? { time: p.time as UTCTimestamp, value: p.value } : { time: p.time as UTCTimestamp }));
}

interface PlacedLine { x: number; height: number; label: string; color: string; dashed: boolean; row: number }

@Component({
  selector: 'app-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (legend().length) {
      <div class="legend">
        @for (l of legend(); track $index) {
          <span><i [style.background]="l.color"></i>{{ l.title }}</span>
        }
      </div>
    }
    <div #wrap class="wrap" (wheel)="zoomed.set(true)" (dblclick)="resetZoom()" (contextmenu)="$event.preventDefault()">
      <div #host class="host" [style.height.px]="height() * density.scale()"></div>
      @if (selection(); as sel) {
        <div class="sel" [style.left.px]="sel.left" [style.width.px]="sel.width" [style.height.px]="sel.height"></div>
      }
      @if (zoomed()) {
        <button type="button" class="reset" (click)="resetZoom()" [title]="t.resetTip">{{ t.reset }}</button>
      }
      @for (v of placed(); track $index) {
        <div class="vl" [class.dashed]="v.dashed" [style.left.px]="v.x" [style.height.px]="v.height" [style.border-color]="v.color">
          <span [style.color]="v.color" [style.top.px]="2 + v.row * 15">{{ v.label }}</span>
        </div>
      }
    </div>
    @if (empty()) { <div class="empty-overlay">{{ emptyText() }}</div> }
  `,
  styles: `
    :host { display: block; position: relative; }
    .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: .6875rem; color: var(--muted); margin-bottom: 4px; }
    .legend i { display: inline-block; width: 10px; height: 3px; margin-right: 5px; vertical-align: middle; }
    .wrap { position: relative; }
    .vl { position: absolute; top: 0; width: 0; border-left: 1px solid; pointer-events: none; z-index: 2; }
    .vl.dashed { border-left-style: dashed; }
    .vl span { position: absolute; top: 2px; left: 4px; font: .6875rem var(--mono); white-space: nowrap; padding: 0 3px;
      background: var(--chart-bg); border-radius: 2px; }
    .sel { position: absolute; top: 0; background: color-mix(in srgb, var(--accent) 18%, transparent);
      border-left: 1px solid var(--accent); border-right: 1px solid var(--accent); pointer-events: none; z-index: 3; }
    .reset { position: absolute; top: 6px; left: 8px; z-index: 4; font: .6875rem var(--mono); padding: 2px 8px; border-radius: 10px;
      border: 1px solid var(--accent); background: var(--chart-bg); color: var(--accent); cursor: pointer; }
    .empty-overlay { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); pointer-events: none; }
  `,
})
export class ChartComponent {
  readonly spec = input.required<ChartSpec>();
  readonly height = input(320);
  readonly emptyText = input(T.empty);
  protected readonly t = T;

  private readonly themes = inject(ThemeService);
  /** Comfort view: taller charts with larger axis text. */
  protected readonly density = inject(DensityService);
  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private chart: IChartApi | null = null;
  private observer: ResizeObserver | null = null;
  private frame = 0;
  private lastSpec: ChartSpec | null = null;
  private onRange: ((r: LogicalRange | null) => void) | null = null;
  protected readonly placed = signal<PlacedLine[]>([]);
  private readonly wrap = viewChild.required<ElementRef<HTMLDivElement>>('wrap');
  /** Zoomed in (wheel or right-drag): shows the "reset zoom" button. */
  protected readonly zoomed = signal(false);
  /** Right-drag zoom: the shaded stretch being selected. Left drag keeps the library's panning. */
  protected readonly selection = signal<{ left: number; width: number; height: number } | null>(null);
  private dragFrom: number | null = null;

  /** Colours of the current theme; recomputed when the theme changes. */
  private readonly theme = computed<ChartTheme>(() => (this.themes.theme(), readChartTheme()));

  protected readonly legend = computed(() => {
    const seen = new Set<string>();
    const t = this.theme();
    return this.spec().series
      .filter((s) => s.title && s.legend !== false)
      .map((s) => ({ title: s.title!, color: s.kind === 'candles' ? t.up : t.color(s.color) }))
      .filter((l) => (seen.has(l.title) ? false : (seen.add(l.title), true)));
  });
  protected readonly empty = computed(() => this.spec().series.every((s) => s.data.length === 0));

  constructor() {
    effect(() => {
      const el = this.host().nativeElement;
      const spec = this.spec();
      const theme = this.theme();
      const scale = this.density.scale();
      untracked(() => this.render(el, spec, theme, scale));
    });
    inject(DestroyRef).onDestroy(() => this.dispose());
    // Right-button drag zooms into the selected stretch. Capture phase, so the chart never sees right-button events.
    effect((onCleanup) => {
      const w = this.wrap().nativeElement;
      const block = (e: MouseEvent) => { if (e.button === 2) e.stopPropagation(); };
      const down = (e: PointerEvent) => this.rightDown(e);
      const move = (e: PointerEvent) => this.rightMove(e);
      const up = (e: PointerEvent) => this.rightUp(e);
      w.addEventListener('pointerdown', down, true);
      w.addEventListener('mousedown', block, true);
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
      onCleanup(() => {
        w.removeEventListener('pointerdown', down, true);
        w.removeEventListener('mousedown', block, true);
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
      });
    });
  }

  private plotX(e: MouseEvent): number | null {
    const chart = this.chart;
    if (!chart) return null;
    const x = e.clientX - this.host().nativeElement.getBoundingClientRect().left;
    return Math.min(Math.max(x, 0), chart.timeScale().width());
  }

  private rightDown(e: PointerEvent): void {
    if (e.button !== 2) return;
    e.stopPropagation();
    this.dragFrom = this.plotX(e);
  }

  private rightMove(e: PointerEvent): void {
    if (this.dragFrom === null || !this.chart) return;
    e.stopPropagation();
    const x = this.plotX(e)!;
    const height = this.chart.panes().reduce((h, p) => h + p.getHeight(), 0);
    this.selection.set({ left: Math.min(this.dragFrom, x), width: Math.abs(x - this.dragFrom), height });
  }

  private rightUp(e: PointerEvent): void {
    if (this.dragFrom === null) return;
    e.stopPropagation();
    const sel = this.selection();
    this.dragFrom = null;
    this.selection.set(null);
    const ts = this.chart?.timeScale();
    if (!sel || !ts || sel.width < 8) return;
    const from = ts.coordinateToLogical(sel.left);
    const to = ts.coordinateToLogical(sel.left + sel.width);
    if (from === null || to === null) return;
    ts.setVisibleLogicalRange({ from, to });
    this.zoomed.set(true);
  }

  private dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    cancelAnimationFrame(this.frame);
    if (this.chart && this.onRange) this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.onRange);
    this.onRange = null;
    this.chart?.remove();
    this.chart = null;
  }

  private render(el: HTMLElement, spec: ChartSpec, theme: ChartTheme, scale: number): void {
    // A theme or density switch redraws the same spec: keep the user's zoom and scroll.
    const keep = spec === this.lastSpec ? this.chart?.timeScale().getVisibleLogicalRange() ?? null : null;
    this.lastSpec = spec;
    this.dispose();
    this.placed.set([]);
    if (typeof ResizeObserver === 'undefined' || !el.isConnected) return; // e.g. jsdom in unit tests
    const mode = spec.mode;
    const c = theme.color;
    const base = themeOptions(theme);
    const chart = createChart(el, {
      ...base,
      width: el.clientWidth,
      height: el.clientHeight,
      layout: { ...base.layout, fontSize: Math.round(11 * scale), fontFamily: MONO, panes: { ...base.layout?.panes, enableResize: true } },
      timeScale: {
        ...base.timeScale, timeVisible: mode === 'calendar', secondsVisible: false, rightOffset: 4,
        tickMarkFormatter: (time: Time, type: number) => {
          const t = time as number;
          if (mode === 'age') return ageLabel(t, false);
          if (mode === 'day') return dayLabel(t);
          const d = new Date(t * 1000);
          // TickMarkType: 0 Year, 1 Month, 2 DayOfMonth, 3 Time, 4 TimeWithSeconds
          return type <= 1 ? tbTickYear.format(d) : type === 2 ? tbTick.format(d) : tbTickTime.format(d);
        },
      },
      localization: {
        timeFormatter: (time: Time) => {
          const t = time as number;
          return mode === 'age' ? ageLabel(t, true) : mode === 'day' ? dayLabel(t, true) : tbFull.format(new Date(t * 1000));
        },
        // No global priceFormatter: it would override each series' own format on the axes (×, compact).
      },
    });
    this.chart = chart;
    // Own ResizeObserver, resizing in the next frame: avoids "ResizeObserver loop" errors from autoSize.
    this.observer = new ResizeObserver(() => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        chart.resize(el.clientWidth, el.clientHeight);
        this.placeLines(chart, spec);
      });
    });
    this.observer.observe(el);

    for (const s of spec.series) {
      const pane = s.pane ?? 0;
      const priceFormat = { type: 'custom' as const, formatter: formatter(s.format), minMove: 1e-9 };
      switch (s.kind) {
        case 'line': {
          const color = c(s.color);
          const series = chart.addSeries(LineSeries, {
            color, lineWidth: s.width ?? 2, lineStyle: s.dashed ? LineStyle.Dashed : LineStyle.Solid,
            priceLineVisible: false, lastValueVisible: s.lastValue ?? true, crosshairMarkerVisible: s.width !== 1,
            title: '', priceFormat,
          }, pane);
          const data = clean(s.data, (p) => Number.isFinite(p.value));
          series.setData(withGaps(s, data));
          if (s.markers?.length && data.length) {
            createSeriesMarkers(series, snapMarkers(s.markers.map((m) => ({ ...m, color: c(m.color) })), data));
          }
          break;
        }
        case 'candles': {
          const series = chart.addSeries(CandlestickSeries, {
            upColor: theme.up, downColor: theme.down, wickUpColor: theme.up, wickDownColor: theme.down,
            borderVisible: false, priceLineVisible: false, priceFormat,
          }, pane);
          series.setData(clean(s.data, (p) => [p.open, p.high, p.low, p.close].every(Number.isFinite))
            .map((p) => ({ ...p, time: p.time as UTCTimestamp })));
          break;
        }
        case 'histogram': {
          const series = chart.addSeries(HistogramSeries, { color: c(s.color), priceLineVisible: false, priceFormat }, pane);
          series.setData(withGaps(s, clean(s.data, (p) => Number.isFinite(p.value))));
          break;
        }
        case 'band': {
          // Lightweight Charts has no band series: fill below `hi` with the band colour, then cover
          // below `lo` with the background colour. Bands are added first so lines draw on top.
          const color = c(s.color);
          const data = clean(s.data, (p) => Number.isFinite(p.lo) && Number.isFinite(p.hi));
          const common = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat };
          const hi = chart.addSeries(AreaSeries, { ...common, lineColor: color, topColor: color, bottomColor: color }, pane);
          const lo = chart.addSeries(AreaSeries, { ...common, lineColor: color, topColor: theme.bg, bottomColor: theme.bg }, pane);
          hi.setData(data.map((p) => ({ time: p.time as UTCTimestamp, value: p.hi })));
          lo.setData(data.map((p) => ({ time: p.time as UTCTimestamp, value: p.lo })));
          break;
        }
      }
    }
    const panes = chart.panes();
    spec.paneStretch?.forEach((f, i) => panes[i]?.setStretchFactor(f));
    if (keep) chart.timeScale().setVisibleLogicalRange(keep);
    else {
      chart.timeScale().fitContent();
      this.zoomed.set(false);
    }
    if (spec.vlines?.length) {
      this.onRange = () => this.placeLines(chart, spec);
      chart.timeScale().subscribeVisibleLogicalRangeChange(this.onRange);
      this.placeLines(chart, spec);
    }
  }

  protected resetZoom(): void {
    this.chart?.timeScale().fitContent();
    this.zoomed.set(false);
  }

  /** Positions the vertical rules over the main pane; hidden when their time is off screen. */
  private placeLines(chart: IChartApi, spec: ChartSpec): void {
    if (!spec.vlines?.length || chart !== this.chart) return;
    const ts = chart.timeScale();
    const height = chart.panes()[0]?.getHeight() ?? 0;
    const width = ts.width();
    const out: PlacedLine[] = [];
    const times = barTimes(spec);
    for (const v of spec.vlines) {
      const t = nearestTime(times, v.time);
      const x = t === null ? null : ts.timeToCoordinate(t as UTCTimestamp);
      if (x === null || x < 0 || x > width) continue;
      out.push({ x: Math.round(x), height, label: v.label, color: this.theme().color(v.color), dashed: v.dashed ?? true, row: 0 });
    }
    // Stagger labels that would overlap the previous one (about 7px per character at 11px mono).
    out.sort((a, b) => a.x - b.x);
    const ends: number[] = [];
    for (const p of out) {
      let row = 0;
      while (row < ends.length && ends[row] > p.x) row++;
      p.row = row;
      ends[row] = p.x + 12 + p.label.length * 7;
    }
    this.placed.set(out);
  }
}

/** Every bar time in the spec, sorted and unique. */
function barTimes(spec: ChartSpec): number[] {
  const set = new Set<number>();
  for (const s of spec.series) for (const p of s.data) set.add(p.time);
  return [...set].sort((a, b) => a - b);
}

/** The bar time closest to `t`; null when `t` lies outside the data. */
export function nearestTime(times: readonly number[], t: number): number | null {
  if (!times.length || t < times[0] || t > times[times.length - 1]) return null;
  let lo = 0, hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid; else hi = mid;
  }
  return t - times[lo] <= times[hi] - t ? times[lo] : times[hi];
}

/** Markers must sit on an existing bar: move each to the first data point at or after its time. */
function snapMarkers(markers: MarkerSpec[], data: LinePt[]): SeriesMarker<Time>[] {
  const out: SeriesMarker<Time>[] = [];
  for (const m of markers) {
    const p = data.find((d) => d.time >= m.time);
    if (!p) continue;
    out.push({ time: p.time as UTCTimestamp, text: m.text, color: m.color, position: m.position ?? 'aboveBar', shape: m.shape ?? 'arrowDown' });
  }
  return out.sort((a, b) => (a.time as number) - (b.time as number));
}
