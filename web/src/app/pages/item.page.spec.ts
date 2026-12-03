import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { CaveatDto, ContextDto, LeagueCurvesDto } from '../api/types';
import { ItemPage, curveLines, curveMarks } from './item.page';

const curves: LeagueCurvesDto = {
  itemId: 29, name: 'Orb of Annulment', today: 89.7,
  leagues: [
    { leagueId: 3, league: 'Dawn of the Hunt', current: false, start: 1743814800, startLevelDiv: 0.04,
      points: [{ day: 0, priceDiv: 0.04, priceEx: 1, index: 1, hoursTraded: 20 }, { day: 1, priceDiv: 0.08, priceEx: 2, index: 2, hoursTraded: 20 }] },
    { leagueId: 830, league: 'Forbidden Rites', current: true, start: 1788559200, startLevelDiv: 0.17,
      points: [{ day: 0, priceDiv: 0.1, priceEx: 5, index: 0.6, hoursTraded: 22 }] },
  ],
  band: [{ day: 0, median: 0.9, lo: 0.6, hi: 1, n: 4 }],
};
const caveat: CaveatDto = { id: 1, itemId: 29, itemName: 'Orb of Annulment', uniqueName: null, effect: 'nerf',
  note: 'Drop rate reduced.', source: 'Patch notes 1.0.0', url: 'https://example.invalid/notes', patch: '1.0.0', historyApplies: false };

describe('item page helpers', () => {
  it('maps leagues to index or Div lines', () => {
    expect(curveLines(curves, 'index')[0].points.map((p) => p.value)).toEqual([1, 2]);
    expect(curveLines(curves, 'div')[1]).toEqual({ name: 'Forbidden Rites', current: true, points: [{ day: 0, value: 0.1 }] });
    expect(curveLines(null, 'index')).toEqual([]);
  });

  it('marks today and the owner milestones once per day', () => {
    const ctx = { horizonDay: 10, profile: { milestones: [{ label: 'Campaign done', day: 10 }, { label: 'Geared', day: 21 }], stopDay: 56 } } as unknown as ContextDto;
    expect(curveMarks(89.7, ctx)).toEqual([
      { day: 89, label: 'today · day 89', today: true }, { day: 10, label: 'Campaign done' }, { day: 21, label: 'Geared' }, { day: 56, label: 'stop' },
    ]);
    expect(curveMarks(null, null)).toEqual([]);
  });
});

describe('ItemPage', () => {
  it('shows the patch caveat banner above the league overlay', async () => {
    const api = {
      leagues: vi.fn().mockResolvedValue([{ id: 830, name: 'Forbidden Rites', kind: 'challenge', hardcore: false, start: 1788559200,
        firstHour: 0, lastHour: 0, active: true, isDefault: true, end: null }]),
      item: vi.fn().mockResolvedValue(null),
      candles: vi.fn().mockResolvedValue([]),
      stats: vi.fn().mockResolvedValue([]),
      lifecycleItem: vi.fn().mockResolvedValue(null),
      lifecycleCurves: vi.fn().mockResolvedValue(curves),
      caveats: vi.fn().mockResolvedValue([caveat, { ...caveat, id: 2, itemId: 5, note: 'other item' }]),
      authConfig: vi.fn().mockResolvedValue({ googleClientId: null, authDisabled: false }),
      me: vi.fn().mockResolvedValue({ signedIn: false, name: null, authDisabled: false }),
      context: vi.fn().mockResolvedValue(null),
      decide: vi.fn().mockResolvedValue({ rows: [] }),
    };
    TestBed.configureTestingModule({ imports: [ItemPage], providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    const f = TestBed.createComponent(ItemPage);
    f.componentRef.setInput('itemId', '29');
    await f.whenStable();
    f.detectChanges();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const banner = el.querySelector('.caveat-banner')!;
    expect(banner.textContent).toContain('Patch 1.0.0:');
    expect(banner.textContent).toContain('Drop rate reduced.');
    expect(banner.textContent).toContain('Past leagues may not apply.');
    expect(banner.querySelector('a')!.getAttribute('href')).toBe('https://example.invalid/notes');
    expect(el.textContent).not.toContain('other item');
    expect(el.querySelector('app-league-overlay-chart')).not.toBeNull();
    expect(api.lifecycleCurves).toHaveBeenCalledWith(29, false, expect.anything());
    // The view context is public now (span, rules, milestones for the marks): asked for once, signed in or not.
    expect(api.context).toHaveBeenCalled();
  });
});
