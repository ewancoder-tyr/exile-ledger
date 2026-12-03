import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TermDirective } from '../help/tip';
import { dict } from '../core/i18n';
import { COLORS, ChartComponent, ChartSpec, SeriesSpec, VLineSpec, ValueFormat, dayTime, pastColor, tint } from './chart.component';

// "This item across leagues": every league's path on one league-day axis. Past leagues are faint lines,
// the band is their range and the median their middle; the current league is drawn bold on top. All values
// arrive display-ready from the API; this component only chooses colours and what is visible.

export interface OverlayLine { name: string; current?: boolean; points: readonly { day: number; value: number | null }[] }
export interface OverlayBandPt { day: number; median: number; lo: number; hi: number }
export interface OverlayMark { day: number; label: string; today?: boolean }

const T = dict({
  en: {
    pastRange: 'past range', pastMedian: 'past median', now: (n: string) => `${n} (now)`, keys: 'Show or hide lines',
    show: (l: string) => `show ${l}`, hide: (l: string) => `hide ${l}`, empty: 'no past-league data yet',
  },
  ru: {
    pastRange: 'прошлый диапазон', pastMedian: 'прошлая медиана', now: (n) => `${n} (сейчас)`, keys: 'Показать или скрыть линии',
    show: (l) => `показать: ${l}`, hide: (l) => `скрыть: ${l}`, empty: 'данных прошлых лиг пока нет',
  },
});

export const BAND_KEY = '__band';
export const MEDIAN_KEY = '__median';

/** The chart for the visible parts. Past leagues keep their colour whatever else is hidden. */
export function overlaySpec(
  lines: readonly OverlayLine[], band: readonly OverlayBandPt[], marks: readonly OverlayMark[],
  hidden: ReadonlySet<string>, format: ValueFormat,
): ChartSpec {
  const series: SeriesSpec[] = [];
  if (band.length && !hidden.has(BAND_KEY)) {
    series.push({ kind: 'band', title: T.pastRange, legend: false, format, color: COLORS.band,
      data: band.map((b) => ({ time: dayTime(b.day), lo: b.lo, hi: b.hi })) });
  }
  let past = 0;
  for (const l of lines) {
    if (l.current) continue;
    const color = tint(pastColor(past++), 0.85);
    if (hidden.has(l.name)) continue;
    series.push({ kind: 'line', title: l.name, legend: false, format, color, width: 1, lastValue: false, data: toPts(l.points) });
  }
  if (band.length && !hidden.has(MEDIAN_KEY)) {
    series.push({ kind: 'line', title: T.pastMedian, legend: false, format, color: COLORS.div, width: 2, lastValue: false,
      data: band.map((b) => ({ time: dayTime(b.day), value: b.median })) });
  }
  for (const l of lines) {
    if (!l.current || hidden.has(l.name)) continue;
    series.push({ kind: 'line', title: l.name, legend: false, format, color: COLORS.current, width: 3, data: toPts(l.points) });
  }
  const vlines: VLineSpec[] = marks.map((m) => ({
    time: dayTime(m.day), label: m.label, color: m.today ? COLORS.current : COLORS.mark, dashed: !m.today,
  }));
  return { mode: 'day', series, vlines };
}

const toPts = (pts: OverlayLine['points']) =>
  pts.filter((p): p is { day: number; value: number } => typeof p.value === 'number' && Number.isFinite(p.value))
    .map((p) => ({ time: dayTime(p.day), value: p.value }));

/** Glossary entry per legend kind. */
const LEGEND_TERM: Record<LegendItem['kind'], string> = { past: 'pastLeagueLine', current: 'currentLeagueLine', band: 'range', median: 'median' };

interface LegendItem { key: string; label: string; color: string; kind: 'past' | 'current' | 'band' | 'median' }

@Component({
  selector: 'app-league-overlay-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartComponent, TermDirective],
  template: `
    <div class="keys" role="group" [attr.aria-label]="t.keys">
      @for (k of keys(); track k.key) {
        <button type="button" class="key" [class]="'key ' + k.kind" [class.off]="hidden().has(k.key)"
          [attr.aria-pressed]="!hidden().has(k.key)" (click)="toggle(k.key)" [appTerm]="legendTerm[k.kind]" [title]="hidden().has(k.key) ? t.show(k.label) : t.hide(k.label)">
          <i [style.background]="k.color"></i>{{ k.label }}
        </button>
      }
    </div>
    <app-chart [spec]="spec()" [height]="height()" [emptyText]="emptyText()" />
  `,
  styles: `
    .keys { display: flex; flex-wrap: wrap; gap: 4px 6px; margin-bottom: 6px; }
    .key { font-size: .6875rem; padding: 1px 8px; background: transparent; border-radius: 10px; color: var(--text); }
    .key i { display: inline-block; width: 12px; height: 2px; margin-right: 6px; vertical-align: middle; }
    .key.current { font-weight: 600; } .key.current i { height: 4px; }
    .key.median i { height: 3px; } .key.band i { height: 9px; opacity: .8; }
    .key.off { color: var(--muted); text-decoration: line-through; } .key.off i { opacity: .25; }
  `,
})
export class LeagueOverlayChartComponent {
  protected readonly legendTerm = LEGEND_TERM;
  readonly lines = input.required<readonly OverlayLine[]>();
  readonly band = input<readonly OverlayBandPt[]>([]);
  readonly marks = input<readonly OverlayMark[]>([]);
  readonly format = input<ValueFormat>('price');
  readonly height = input(360);
  readonly emptyText = input(T.empty);
  protected readonly t = T;

  protected readonly hidden = signal<ReadonlySet<string>>(new Set());

  protected readonly spec = computed(() => overlaySpec(this.lines(), this.band(), this.marks(), this.hidden(), this.format()));

  protected readonly keys = computed<LegendItem[]>(() => {
    const out: LegendItem[] = [];
    for (const l of this.lines()) if (l.current) out.push({ key: l.name, label: T.now(l.name), color: 'var(--c-current)', kind: 'current' });
    if (this.band().length) {
      out.push({ key: MEDIAN_KEY, label: T.pastMedian, color: 'var(--c-div)', kind: 'median' });
      out.push({ key: BAND_KEY, label: T.pastRange, color: 'var(--c-band)', kind: 'band' });
    }
    let i = 0;
    for (const l of this.lines()) if (!l.current) out.push({ key: l.name, label: l.name, color: pastColor(i++), kind: 'past' });
    return out;
  });

  protected toggle(key: string): void {
    const next = new Set(this.hidden());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.hidden.set(next);
  }
}
