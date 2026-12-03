import { computed, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { ViewService } from '../core/view.service';
import { TestBed } from '@angular/core/testing';
import { ApiService } from '../api/api.service';
import type { UniqueRowDto } from '../api/types';
import { UniquesPage, UniqueFilters, categoryLabel, filterUniques, isCorrupted, loadColumns, summarize, typeLabel } from './uniques.page';

function u(name: string, valueDiv: number, opts: Partial<UniqueRowDto> = {}): UniqueRowDto {
  return {
    key: `UniqueArmours:${name}`, name, baseType: 'Silk Robe', category: 'Body Armour', type: 'UniqueArmours', valueDiv,
    valueEx: valueDiv * 400, listings: 20, levelRequired: 30, dropLevel: 20, change24h: null, change7d: null, suspect: null,
    icon: null, spark: [], ...opts,
  };
}
const none: UniqueFilters = { q: '', type: '', category: '', minDiv: 0, minListings: 0, maxLevel: null, hideSuspect: false, corrupted: 'all' };

describe('uniques helpers', () => {
  it('cleans poe.ninja categories and types for display', () => {
    expect(categoryLabel('[Mace|Two Hand Mace]')).toBe('Two Hand Mace');
    expect(categoryLabel('[Dagger]')).toBe('Dagger');
    expect(categoryLabel('Body Armour')).toBe('Body Armour');
    expect(categoryLabel(null)).toBe('—');
    expect(typeLabel('UniqueArmours')).toBe('Armours');
    expect(typeLabel('PrecursorTablets')).toBe('PrecursorTablets');
  });

  it('detects corrupted rows by key or name', () => {
    expect(isCorrupted({ key: 'UniqueArmours:X|corrupted', name: 'X' })).toBe(true);
    expect(isCorrupted({ key: 'k', name: 'X (corrupted)' })).toBe(true);
    expect(isCorrupted({ key: 'k', name: 'X' })).toBe(false);
  });

  it('applies every filter', () => {
    const rows = [
      u('Temporalis', 50), u('Cheap', 0.2, { listings: 3 }), u('Shady', 900, { suspect: 'only 1 listing' }),
      u('High', 5, { levelRequired: 70, category: '[Bow]', type: 'UniqueWeapons' }),
      u('Broken (corrupted)', 2, { key: 'UniqueArmours:Broken|corrupted' }),
    ];
    const names = (f: Partial<UniqueFilters>) => filterUniques(rows, { ...none, ...f }).map((r) => r.name);
    expect(names({})).toHaveLength(5);
    expect(names({ q: 'silk temp' })).toEqual(['Temporalis']);
    expect(names({ q: 'bow' })).toEqual(['High']);
    expect(names({ minDiv: 1, hideSuspect: true, corrupted: 'hide' })).toEqual(['Temporalis', 'High']);
    expect(names({ minListings: 10, maxLevel: 40, corrupted: 'only' })).toEqual(['Broken (corrupted)']);
    expect(names({ type: 'UniqueWeapons' })).toEqual(['High']);
    expect(names({ category: 'Body Armour', minDiv: 10 })).toEqual(['Temporalis', 'Shady']);
  });

  it('summarizes count, ≥1 Div and the top category', () => {
    expect(summarize([u('a', 2), u('b', 0.5), u('c', 1, { category: '[Bow]' })]))
      .toEqual({ count: 3, worthDiv: 2, topCategory: 'Body Armour', topCount: 2 });
    expect(summarize([])).toEqual({ count: 0, worthDiv: 0, topCategory: null, topCount: 0 });
  });

  it('loads columns from storage, ignoring unknown keys and bad JSON', () => {
    const all = ['valueDiv', 'listings', 'change7d'] as const;
    const store = (v: string | null) => ({ getItem: () => v });
    expect([...loadColumns(store('["listings","bogus"]'), all, ['valueDiv'])]).toEqual(['listings']);
    expect([...loadColumns(store('{bad'), all, ['valueDiv'])]).toEqual(['valueDiv']);
    expect([...loadColumns(null, all, ['change7d'])]).toEqual(['change7d']);
  });
});

/** The context bar's state, without the API calls behind it. */
function viewStub(mode: 'full' | 'focus' = 'full') {
  const m = signal(mode);
  return {
    mode: m, focus: computed(() => m() === 'focus'), setMode: (x: 'full' | 'focus') => m.set(x), key: signal('k'), q: signal({}),
    league: signal(null), ctx: signal(null), customSpan: signal(false), helpOn: signal(true), from: signal(null), to: signal(null),
    rules: signal({ minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 }),
  };
}

describe('UniquesPage', () => {
  it('renders rows, chips and opens the detail panel', async () => {
    const uniqueHistory = vi.fn().mockResolvedValue({ key: 'UniqueArmours:A', name: 'A', baseType: 'Silk Robe', priceLeague: 'L',
      points: [{ t: 1796309666, valueDiv: 2, listings: 20 }],
      current: { league: 'L', points: [{ day: 1.5, valueDiv: 1, valueEx: 400, listings: 30 }, { day: 2.5, valueDiv: 2, valueEx: 800, listings: 20 }] } });
    const api = { uniques: vi.fn().mockResolvedValue({ priceLeague: 'L', asOf: 1796309666, exPerDiv: 400,
      items: [u('A', 2, { spark: [0, 1, 2] }), u('B', 0.5)] }), uniqueHistory,
      decide: vi.fn().mockResolvedValue({ rows: [{ key: 'u:A|Silk Robe', kind: 'unique', name: 'A', baseType: 'Silk Robe', decision: 'SellNow',
        label: 'Sell now', reason: 'Usually falls by your horizon.', vsBasket: -0.3, sellAt: null, uniqueKey: 'UniqueArmours:A' }] }) };
    TestBed.configureTestingModule({ imports: [UniquesPage], providers: [provideRouter([]), { provide: ApiService, useValue: api }, { provide: ViewService, useValue: viewStub() }] });
    const f = TestBed.createComponent(UniquesPage);
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('2 items');
    expect(el.textContent).toContain('1 worth ≥ 1 Div');
    el.querySelector<HTMLElement>('tbody tr.clickable')!.click();
    await f.whenStable();
    f.detectChanges();
    expect(uniqueHistory).toHaveBeenCalledWith('UniqueArmours:A', expect.anything());
    expect(el.textContent).toContain('L, day by day');
    expect(el.textContent).toContain('copies were listed for sale that day');
    expect(el.textContent).toContain('last 7 days');
    await f.whenStable();
    f.detectChanges();
    expect(el.querySelector('[data-help="uniques.verdict"]')?.textContent).toContain('Sell now');
  });
});

describe('uniques past leagues', () => {
  it('builds overlay lines: past leagues, plus this league by day since its start', async () => {
    const { uniqueLines } = await import('./uniques.page');
    const h = { key: 'k', name: 'A', baseType: null, priceLeague: 'L', points: [{ t: 1000 + 86400 * 2, valueDiv: 3, listings: 1 }],
      past: [{ league: 'Old', points: [{ day: 1.5, valueDiv: 2, valueEx: 800, listings: 4 }] }] };
    expect(uniqueLines(h, 1000)).toEqual([
      { name: 'Old', points: [{ day: 1.5, value: 2 }] }, { name: 'L', current: true, points: [{ day: 2, value: 3 }] },
    ]);
    expect(uniqueLines({ ...h, past: [] }, 1000)).toEqual([]);
    expect(uniqueLines(h, null)).toHaveLength(1);
    // poe2scout's daily curve wins over our snapshots for this league.
    const cur = { league: 'L', points: [{ day: 5.5, valueDiv: 4, valueEx: 1600, listings: 9 }] };
    expect(uniqueLines({ ...h, current: cur }, 1000)[1]).toEqual({ name: 'L', current: true, points: [{ day: 5.5, value: 4 }] });
  });

  it('draws this league day by day, cut to the chosen range', async () => {
    const { dailySpec } = await import('./uniques.page');
    const points = Array.from({ length: 40 }, (_, i) => ({ day: i + 0.5, valueDiv: i, valueEx: i * 400, listings: 10 + i }));
    const h = { key: 'k', name: 'A', baseType: null, priceLeague: 'L', points: [], current: { league: 'L', points } };
    expect(dailySpec(h, 'all')!.series[0].data).toHaveLength(40);
    expect(dailySpec(h, 30)!.series[0].data).toHaveLength(30);
    expect(dailySpec(h, 7)!.series[1].data).toHaveLength(7);
    expect(dailySpec({ ...h, current: null }, 'all')).toBeNull();
    // Missing days stay as empty slots.
    const gappy = { ...h, current: { league: 'L', points: [points[0], points[5]] } };
    const data = dailySpec(gappy, 'all')!.series[0].data as { value: number }[];
    expect(data).toHaveLength(6);
    expect(data.filter((p) => Number.isNaN(p.value))).toHaveLength(4);
  });

  it('shows Expected as the past-leagues column with the raw numbers in its tooltip', async () => {
    const api = { uniques: vi.fn().mockResolvedValue({ priceLeague: 'L', asOf: 1796309666, exPerDiv: 400,
      items: [u('A', 2, { past: { median: 0.35, lo: -0.2, hi: 0.9, n: 4, agree: 0.75, excluded: 0, from: 'day 0–3', to: 'day 7–14', expected: 0.2, net: 0.29, worstNet: -0.24, confidence: 'medium' } })] }) };
    TestBed.configureTestingModule({ imports: [UniquesPage], providers: [provideRouter([]), { provide: ApiService, useValue: api }, { provide: ViewService, useValue: viewStub() }] });
    const f = TestBed.createComponent(UniquesPage);
    await f.whenStable();
    f.detectChanges();
    const cell = [...(f.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('td.num')].find((td) => td.textContent!.includes('+20%'))!;
    expect(cell.textContent).toContain('n4');
    expect(cell.title).toContain('Expected +20% (medium confidence)');
    expect(cell.title).toContain('median +35%');
    expect(cell.title).toContain('poe2scout asking prices');
    expect(cell.title).toContain('-20% .. +90%');
    expect(cell.title).toContain('3/4 agree');
  });
});
