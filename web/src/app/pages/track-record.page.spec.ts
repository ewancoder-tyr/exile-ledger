import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { BacktestDto } from '../api/types';
import { acc } from '../shared/accuracy.fixture.spec-helper';
import { TrackRecordPage, bandHeadline, kindTables, startPhases } from './track-record.page';

const fixture: BacktestDto = {
  computedAt: 1796322079, leagues: ['Dawn of the Hunt', 'Rise of the Abyssal'], method: 'Each past league is predicted from the other leagues.',
  spans: [
    acc({ from: 'all', to: 'all', predictions: 37720 }),
    acc({ to: 'day 3–7', errP10: -0.53, errP90: 0.94 }),
    acc(),
    acc({ from: 'day 3–7', to: 'day 7–14' }),
    acc({ mode: 'forward', to: 'day 7–14', directionHit: 0.65, confidentHit: 0.72, leagues: 3 }),
    acc({ kind: 'unique', to: 'day 7–14', directionHit: 0.95, buys: 0, sells: 0, holdSwitches: 0, holdSwitchWins: 0 }),
  ],
};

describe('track record helpers', () => {
  it('lists start phases and builds one table per kind with the all-spans row last', () => {
    expect(startPhases(fixture.spans)).toEqual(['day 0–3', 'day 3–7']);
    const t = kindTables(fixture.spans, 'loo', 'day 0–3');
    expect(t.map((x) => x.kind)).toEqual(['currency', 'unique']);
    expect(t[0].rows.map((r) => r.to)).toEqual(['day 3–7', 'day 7–14', 'all']);
    expect(t[0].picks).toBe(true);
    expect(t[1].picks).toBe(false);
    expect(t[1].holds).toBe(false);
    expect(bandHeadline(t[0].rows)).toContain('By day 7–14 it widens to -67%…+203%.');
  });
});

describe('TrackRecordPage', () => {
  it('renders the tables from the fixture and toggles the mode', async () => {
    TestBed.configureTestingModule({ imports: [TrackRecordPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: { backtest: vi.fn().mockResolvedValue(fixture),
        context: vi.fn(() => Promise.reject(new Error("not in this test"))), authConfig: vi.fn(() => Promise.reject(new Error("not in this test"))), me: vi.fn(() => Promise.reject(new Error("not in this test"))) } }] });
    const f = TestBed.createComponent(TrackRecordPage);
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Each past league is predicted from the other leagues.');
    expect(el.textContent).toContain('The bands are wide.');
    expect(el.textContent).toContain('not a price target');
    const tables = el.querySelectorAll('table');
    expect(tables).toHaveLength(2);
    expect(tables[0].querySelectorAll('tbody tr')).toHaveLength(3);
    expect(tables[0].textContent).toContain('83%');
    expect(tables[0].textContent).toContain('-67%…+203%');
    expect(tables[0].textContent).toContain('all spans');
    expect(tables[0].querySelector('thead')!.textContent).toContain('Buy picks');
    expect(tables[1].querySelector('thead')!.textContent).not.toContain('Buy picks');

    [...el.querySelectorAll<HTMLButtonElement>('.seg button')].find((b) => b.textContent!.includes('forward'))!.click();
    await f.whenStable();
    f.detectChanges();
    const t2 = el.querySelectorAll('table');
    expect(t2).toHaveLength(1);
    expect(t2[0].querySelectorAll('tbody tr')).toHaveLength(1);
    expect(t2[0].textContent).toContain('72%');
    expect(el.textContent).toContain('forward: each league predicted only from leagues');
  });
});
