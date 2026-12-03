import { TestBed } from '@angular/core/testing';
import { BAND_KEY, LeagueOverlayChartComponent, MEDIAN_KEY, OverlayLine, overlaySpec } from './league-overlay-chart.component';
import { COLORS, dayTime } from './chart.component';

const lines: OverlayLine[] = [
  { name: 'Dawn of the Hunt', points: [{ day: 0, value: 1 }, { day: 1, value: 1.4 }, { day: 2, value: null }] },
  { name: 'Rise of the Abyssal', points: [{ day: 0, value: 0.8 }, { day: 1, value: 1.1 }] },
  { name: 'Forbidden Rites', current: true, points: [{ day: 0, value: 0.6 }, { day: 1, value: 1.3 }] },
];
const band = [{ day: 0, median: 0.9, lo: 0.6, hi: 1 }, { day: 1, median: 1.2, lo: 1.1, hi: 1.4 }];

describe('overlaySpec', () => {
  it('draws band, faint past leagues, median and the bold current league on a league-day axis', () => {
    const s = overlaySpec(lines, band, [{ day: 1, label: 'today', today: true }, { day: 10, label: 'Campaign done' }], new Set(), 'mult');
    expect(s.mode).toBe('day');
    expect(s.series.map((x) => `${x.kind}:${x.title}`)).toEqual([
      'band:past range', 'line:Dawn of the Hunt', 'line:Rise of the Abyssal', 'line:past median', 'line:Forbidden Rites',
    ]);
    const cur = s.series[4];
    expect(cur.kind === 'line' && cur.width).toBe(3);
    expect(cur.kind === 'line' && cur.color).toBe(COLORS.current);
    const past = s.series[1];
    expect(past.kind === 'line' && past.data).toEqual([{ time: dayTime(0), value: 1 }, { time: dayTime(1), value: 1.4 }]);
    expect(s.series.every((x) => x.format === 'mult')).toBe(true);
    expect(s.vlines?.map((v) => v.label)).toEqual(['today', 'Campaign done']);
  });

  it('hides toggled parts but keeps past-league colours stable', () => {
    const all = overlaySpec(lines, band, [], new Set(), 'price');
    const some = overlaySpec(lines, band, [], new Set([BAND_KEY, MEDIAN_KEY, 'Dawn of the Hunt']), 'price');
    expect(some.series.map((x) => x.title)).toEqual(['Rise of the Abyssal', 'Forbidden Rites']);
    const color = (s: typeof all, t: string) => s.series.find((x) => x.title === t)!;
    expect((color(some, 'Rise of the Abyssal') as { color: string }).color).toBe((color(all, 'Rise of the Abyssal') as { color: string }).color);
  });
});

describe('LeagueOverlayChartComponent', () => {
  it('renders a toggleable legend', async () => {
    const f = TestBed.createComponent(LeagueOverlayChartComponent);
    f.componentRef.setInput('lines', lines);
    f.componentRef.setInput('band', band);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const keys = [...el.querySelectorAll<HTMLButtonElement>('button.key')];
    expect(keys.map((k) => k.textContent!.trim())).toEqual([
      'Forbidden Rites (now)', 'past median', 'past range', 'Dawn of the Hunt', 'Rise of the Abyssal',
    ]);
    keys[3].click();
    await f.whenStable();
    expect(keys[3].classList).toContain('off');
    expect(keys[3].getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('app-chart')).not.toBeNull();
  });
});
