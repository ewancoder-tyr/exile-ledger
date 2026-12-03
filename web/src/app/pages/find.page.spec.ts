import type { LookupDossierDto, LookupHitDto } from '../api/types';
import { rankHits } from '../shared/lookup-search.component';
import { findLinks, phaseRows } from './find.page';

const hit = (key: string, kind: string, name: string, priceDiv: number | null, baseType: string | null = null, group = 'g'): LookupHitDto =>
  ({ key, kind, name, baseType, group, priceDiv, decision: 'Sell', label: 'Sell', icon: null, itemLevel: null });

describe('Find', () => {
  const index = [
    hit('c:2', 'currency', 'Sanguine Diviner', 0.01),
    hit('c:1', 'currency', 'Divine Orb', 1),
    hit('u:A|Stellar Amulet', 'unique', 'Astramentis', 2, 'Stellar Amulet', 'amulet'),
    hit('b:Ruby Ring|', 'base', 'Ruby Ring', null, 'Ruby Ring', 'Rings'),
  ];

  it('ranks a name prefix above a name that only contains the text', () => {
    expect(rankHits(index, 'divin').map((h) => h.key)).toEqual(['c:1', 'c:2']);
  });

  it('matches words across name, base and group; blank matches nothing', () => {
    expect(rankHits(index, 'amulet stellar').map((h) => h.key)).toEqual(['u:A|Stellar Amulet']);
    expect(rankHits(index, 'rings')[0].key).toBe('b:Ruby Ring|');
    expect(rankHits(index, '   ')).toEqual([]);
  });

  it('links each kind to the pages that know more about it', () => {
    const d = (row: Partial<LookupDossierDto['row']>, unique: LookupDossierDto['unique'] = null) =>
      ({ row: { kind: 'currency', name: 'X', itemId: null, baseType: null, uniqueKey: null, ...row }, unique } as unknown as LookupDossierDto);
    const cur = findLinks(d({ kind: 'currency', itemId: 7, name: 'Chaos Orb' })).map((l) => l.path);
    expect(cur).toContain('/item/7');
    expect(cur).toContain('/hold');
    const uni = findLinks(d({ kind: 'unique', name: 'Astramentis' }, { key: 'UniqueAccessories:Astramentis' } as LookupDossierDto['unique']));
    expect(uni.find((l) => l.path === '/uniques')?.query).toEqual({ u: 'UniqueAccessories:Astramentis', q: 'Astramentis' });
    const base = findLinks(d({ kind: 'base', name: 'Ruby Ring', baseType: 'Ruby Ring' }));
    expect(base.find((l) => l.path === '/decide')?.query).toEqual({ kind: 'base', q: 'Ruby Ring' });
  });

  it('builds the per-phase rows from the comparison', () => {
    const c = { phases: ['d0', 'd3'], days: [1, 5], divPower: [100, 110], note: '',
      series: [{ key: 'c:7', name: 'Chaos', priceDiv: [0.01, null], power: [100, null], leagues: [5, 0] }] };
    expect(phaseRows(c, 'c:7')).toEqual([
      { phase: 'd0', price: 0.01, power: 100, divPower: 100, n: 5 },
      { phase: 'd3', price: null, power: null, divPower: 110, n: 0 },
    ]);
    expect(phaseRows(c, 'c:9')).toEqual([]);
  });
});
