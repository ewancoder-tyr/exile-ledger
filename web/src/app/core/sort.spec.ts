import { SortState, sortRows } from './sort';
import { signal } from '@angular/core';

describe('sortRows', () => {
  const rows = [{ n: 'b', v: 2 }, { n: 'a', v: null }, { n: 'c', v: 5 }, { n: 'd', v: Number.NaN }, { n: 'e', v: -1 }];

  it('sorts numbers and keeps nulls and NaN last in both directions', () => {
    expect(sortRows(rows, (r) => r.v, 'desc').map((r) => r.n)).toEqual(['c', 'b', 'e', 'a', 'd']);
    expect(sortRows(rows, (r) => r.v, 'asc').map((r) => r.n)).toEqual(['e', 'b', 'c', 'a', 'd']);
  });

  it('sorts strings', () => {
    expect(sortRows(rows, (r) => r.n, 'asc').map((r) => r.n)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('SortState toggles direction on the same column and resets on a new one', () => {
    const s = new SortState<'v' | 'n'>('v');
    const sorted = s.apply(signal(rows), { v: (r) => r.v, n: (r) => r.n });
    expect(sorted()[0].n).toBe('c');
    s.toggle('v');
    expect(s.dir()).toBe('asc');
    expect(sorted()[0].n).toBe('e');
    s.toggle('n', 'asc');
    expect(sorted()[0].n).toBe('a');
    expect(s.indicator('n')).toBe('▲');
  });
});
