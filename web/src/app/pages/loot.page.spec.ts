import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { LootEntryDto } from '../api/types';
import { LootPage, currencyGroup, fmtValue, otherEntries, pickCurrency, pickEntries, verdictLabel } from './loot.page';

function e(name: string, valueDiv: number, verdict: string, opts: Partial<LootEntryDto> = {}): LootEntryDto {
  return {
    kind: 'unique', itemId: null, name, baseType: null, group: 'Belt', valueDiv, valueEx: valueDiv * 400, listings: 50,
    dropLevel: 1, levelRequired: 1, change7d: null, verdict, suspect: null, note: '', icon: null, key: null, ...opts,
  };
}

describe('loot helpers', () => {
  it('formats value in Div from 1 Div, else in Ex', () => {
    expect(fmtValue(145, 58000)).toBe('145.0 Div');
    expect(fmtValue(1, 400)).toBe('1.00 Div');
    expect(fmtValue(0.05, 20)).toBe('20.00 Ex');
  });

  it('picks by verdict, excludes suspect, searches name/base/group, sorts by value', () => {
    const rows = [
      e('Cheap', 0.1, 'sell'), e('Mageblood', 145, 'sell', { baseType: 'Heavy Belt' }),
      e('Fake', 9999, 'sell', { suspect: 'only 1 listing' }), e('Trash', 0.001, 'vendor'),
    ];
    expect(pickEntries(rows, '', { verdicts: ['sell'] }).map((r) => r.name)).toEqual(['Mageblood', 'Cheap']);
    expect(pickEntries(rows, 'heavy', { verdicts: ['sell'] }).map((r) => r.name)).toEqual(['Mageblood']);
    expect(pickEntries(rows, 'belt', { suspect: 'only' }).map((r) => r.name)).toEqual(['Fake']);
  });

  it('collects suspect, vendor and low rows for the collapsed section', () => {
    const rows = [e('A', 1, 'sell'), e('B', 2, 'sell', { suspect: 'few' }), e('C', 0, 'vendor'), e('D', 0.5, 'low'), e('E', 3, 'keep')];
    expect(otherEntries(rows, '').map((r) => r.name)).toEqual(['B', 'D', 'C']);
  });

  it('groups exchange items by their Decide verdict, falling back to the loot verdict', () => {
    const c = (name: string, v: number, verdict: string, decision?: string) => e(name, v, verdict, { kind: 'currency', decision: decision ?? null });
    const rows = [
      c('Jeweller', 0.09, 'sell', 'SellNow'), c('Splinter', 0.004, 'low', 'SellNow'), c('Annul', 0.07, 'sell', 'Buy'),
      c('Chaos', 0.02, 'low', 'SellLater'), c('Regal', 0.05, 'sell', 'Sell'), c('Wisdom', 0.0001, 'low', 'Vendor'), c('Old', 0.3, 'keep'),
    ];
    expect(pickCurrency(rows, '', 'now').map((r) => r.name)).toEqual(['Jeweller', 'Splinter']);
    expect(pickCurrency(rows, '', 'later').map((r) => r.name)).toEqual(['Old', 'Annul', 'Chaos']);
    expect(pickCurrency(rows, '', 'whenever').map((r) => r.name)).toEqual(['Regal']);
    expect(currencyGroup(rows[5])).toBeNull();
    expect(otherEntries(rows, '').map((r) => r.name)).toEqual(['Wisdom']);
  });

  it('labels verdicts, passing unknown ones through', () => {
    expect(verdictLabel('sell')).toContain('sell');
    expect(verdictLabel('mystery')).toBe('mystery');
  });
});

describe('LootPage', () => {
  it('loads loot with the saved level and renders the lists', async () => {
    const loot = vi.fn().mockResolvedValue({
      context: {}, priceLeague: 'Forbidden Rites', uniquesAsOf: 1796309666, exPerDiv: 400, characterLevel: 30, lootMinEx: 10,
      uniques: [e('Mageblood', 145, 'sell', { icon: 'x.png', past: { median: 2, lo: 1, hi: 3, n: 4, agree: 1, excluded: 0, from: 'day 0–3', to: 'day 7–14',
        expected: 0.5, net: 1.9, worstNet: 0.9, confidence: 'high' } }), e('Shady', 900, 'sell', { suspect: 'only 1 listing' })],
      currency: [e('Divine Orb', 1, 'keep', { kind: 'currency', group: 'Currency' }), e('Mirror', 7400, 'sell', { kind: 'currency', group: 'Currency' })],
    });
    const api = { profile: vi.fn().mockResolvedValue({ characterLevel: 30 }), loot, lootFilterUrl: () => '/api/lootfilter?minEx=10', lootFilterInfo: vi.fn().mockResolvedValue({ custom: false, customName: null, version: '0.10.4a', autoStrictness: 1, characterLevel: 30, levels: [{ level: 1, name: 'REGULAR', available: true }] }),
      lootFilterPreview: vi.fn().mockResolvedValue({ league: 'L', priceBasis: null, exPerDiv: 400, minEx: 10, characterLevel: 30, defaults: [2, 0.5, 0.1],
        tiers: [{ name: 'T1', minDiv: 2, loud: true, count: 1, top: ['Mirror of Kalandra'] }, { name: 'T4', minDiv: 0, loud: false, count: 3, top: ['Regal Orb'] }] }) };
    TestBed.configureTestingModule({ imports: [LootPage], providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    const f = TestBed.createComponent(LootPage);
    await f.whenStable();
    f.detectChanges();
    await f.whenStable();
    expect(loot).toHaveBeenCalledWith(30, expect.anything());
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Mageblood');
    expect(text).toContain('Mirror');
    expect(text).toContain('Forbidden Rites');
    expect(text).not.toContain('Shady'); // suspect rows only in the collapsed section
    expect(text).toContain('+50%'); // the shared Expected, not the raw +200% median
    expect(text).not.toContain('+200%');
    expect(text).toContain('Mirror of Kalandra'); // the filter's tier preview
    expect(api.lootFilterPreview).toHaveBeenCalledWith(null, { t1: null, t2: null, t3: null }, expect.anything());
  });
});
