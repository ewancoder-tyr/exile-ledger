import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import { DataPage, ago } from './data.page';

describe('DataPage', () => {
  it('lists every source with its state, holes and last error', async () => {
    const now = Math.floor(Date.now() / 1000);
    const api = {
      status: vi.fn().mockResolvedValue({ realm: 'poe2', newestHour: now, rawOk: 1, rawMissing: 0, rawError: 0, expectedHours: 1, backfillPercent: 100, serverTime: now }),
      dataHealth: vi.fn().mockResolvedValue({ now, allOk: false, sources: [
        { key: 'cx', label: 'Currency Exchange history', state: 'ok', newest: now - 3600, lastSuccess: now - 600, lastErrorAt: null, lastError: null,
          every: 'every hour', detail: '1 fetched', gaps: null },
        { key: 'poe2scout', label: 'poe2scout unique prices by day', state: 'failing', newest: now - 6 * 86400, lastSuccess: now - 6 * 86400,
          lastErrorAt: now - 60, lastError: 'HttpRequestException: 503', every: 'daily', detail: null, gaps: null },
      ] }),
    } as Partial<ApiService>;
    TestBed.configureTestingModule({ imports: [DataPage], providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    const f = TestBed.createComponent(DataPage);
    await f.whenStable();
    f.detectChanges();
    const t = (f.nativeElement as HTMLElement).textContent!;
    expect(t).toContain('1 source(s) need attention');
    expect(t).toContain('up to date');
    expect(t).toContain('HttpRequestException: 503');
    expect(ago(null, now)).toBe('never');
    expect(ago(now - 7200, now)).toBe('2 h ago');
  });
});
