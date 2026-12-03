import type { ScreenerRowDto } from '../api/types';
import {
  ViewState, applyFilters, chipLabel, chipMatches, formatChips, parseChip, parseChips, parseSavedViews, upsertView,
  viewFromQuery, viewToQuery,
} from './filters';

function row(name: string, o: { chg24h?: number | null; vol?: number; median?: number; agree?: number; drop?: number | null } = {}): ScreenerRowDto {
  return {
    row: {
      itemId: 1, name, path: 'p', category: 'Currency', mapped: true, hour: 0, priceDiv: 1, priceEx: 400,
      chg1h: 0, chg24h: o.chg24h === undefined ? 0 : o.chg24h, chg7d: 0, vol24hDiv: o.vol ?? 0, vol24hEx: 0, vol24hItem: 0,
      hoursTraded24h: 24, stock: 0, stockChg24h: null, zValue: null, rsi14: null, confidence: 1, pricedInEx: false, spark: [],
    },
    dropLevel: o.drop ?? null,
    prior: o.median === undefined ? null : { median: o.median, lo: -1, hi: 1, n: 5, agree: o.agree ?? 0.8, excluded: 0, from: 'a', to: 'b',
      expected: o.median * 0.6, net: o.median, worstNet: -1, confidence: 'high' },
  };
}

describe('filter chips', () => {
  it('parses ASCII and unicode operators, percent signs and spaces', () => {
    expect(parseChip('chg24h<=-20')).toEqual({ field: 'chg24h', op: '<=', value: -20 });
    expect(parseChip(' priorMedian ≥ 30% ')).toEqual({ field: 'priorMedian', op: '>=', value: 30 });
    expect(parseChip('vol24hDiv>.5')).toEqual({ field: 'vol24hDiv', op: '>', value: 0.5 });
    expect(parseChip('dropLevel=65')).toEqual({ field: 'dropLevel', op: '=', value: 65 });
  });

  it('rejects unknown fields and malformed input', () => {
    expect(parseChip('nope>1')).toBeNull();
    expect(parseChip('chg24h>>1')).toBeNull();
    expect(parseChip('chg24h>abc')).toBeNull();
    expect(parseChip('')).toBeNull();
  });

  it('round-trips a chip list and drops bad entries', () => {
    const s = 'vol24hDiv>=50,chg24h<-20,bad,priorAgree>=0.6';
    const chips = parseChips(s);
    expect(chips).toHaveLength(3);
    expect(formatChips(chips)).toBe('vol24hDiv>=50,chg24h<-20,priorAgree>=0.6');
    expect(parseChips(formatChips(chips))).toEqual(chips);
    expect(parseChips(null)).toEqual([]);
  });

  it('labels chips for display', () => {
    expect(chipLabel({ field: 'chg24h', op: '<=', value: -20 })).toBe('24h ≤ -20%');
    expect(chipLabel({ field: 'vol24hDiv', op: '>=', value: 50 })).toBe('Vol 24h (Div) ≥ 50');
  });

  it('compares percent fields in percent and others as-is', () => {
    const r = row('a', { chg24h: -0.25, vol: 60 });
    expect(chipMatches({ field: 'chg24h', op: '<=', value: -20 }, r)).toBe(true);
    expect(chipMatches({ field: 'chg24h', op: '<', value: -30 }, r)).toBe(false);
    expect(chipMatches({ field: 'vol24hDiv', op: '>=', value: 60 }, r)).toBe(true);
    expect(chipMatches({ field: 'vol24hDiv', op: '>', value: 60 }, r)).toBe(false);
    expect(chipMatches({ field: 'chg24h', op: '=', value: -25 }, r)).toBe(true);
  });

  it('never matches a missing value', () => {
    expect(chipMatches({ field: 'chg24h', op: '<', value: 1000 }, row('a', { chg24h: null }))).toBe(false);
    expect(chipMatches({ field: 'priorMedian', op: '>', value: -1000 }, row('a'))).toBe(false);
    expect(chipMatches({ field: 'dropLevel', op: '>', value: 0 }, row('a', { drop: null }))).toBe(false);
  });

  it('ANDs all chips', () => {
    const rows = [row('a', { vol: 100, median: 0.4, agree: 0.8 }), row('b', { vol: 100, median: 0.4, agree: 0.4 }), row('c', { vol: 1, median: 0.5 })];
    const out = applyFilters(rows, parseChips('vol24hDiv>=50,priorMedian>=30,priorAgree>=0.6'));
    expect(out.map((r) => r.row.name)).toEqual(['a']);
    expect(applyFilters(rows, [])).toHaveLength(3);
  });
});

describe('view state', () => {
  const d: ViewState = { q: '', cat: '', minVol: 0, filters: [], sort: 'vol24hDiv', dir: 'desc', cols: null, group: false };
  const sortKeys = ['vol24hDiv', 'chg24h', 'absChg24h'];
  const colKeys = ['name', 'chg24h', 'spark'];

  it('omits defaults from the query string', () => {
    expect(Object.values(viewToQuery(d, d)).every((v) => v === null)).toBe(true);
  });

  it('round-trips a non-default state through query params', () => {
    const v: ViewState = { q: 'omen', cat: 'Omens', minVol: 5, filters: parseChips('chg24h<=-20'), sort: 'absChg24h', dir: 'desc', cols: ['name', 'chg24h'], group: true };
    const q = viewToQuery(v, d);
    expect(q).toEqual({ q: 'omen', cat: 'Omens', minVol: '5', f: 'chg24h<=-20', sort: '-absChg24h', cols: 'name,chg24h', group: '1' });
    expect(viewFromQuery(q, sortKeys, colKeys)).toEqual(v);
  });

  it('ignores unknown sort keys and columns', () => {
    const p = viewFromQuery({ sort: 'evil', cols: 'name,bogus', minVol: '-3', group: 'x' }, sortKeys, colKeys);
    expect(p).toEqual({ cols: ['name'] });
    expect(viewFromQuery({ sort: 'chg24h' }, sortKeys, colKeys)).toEqual({ sort: 'chg24h', dir: 'asc' });
  });

  it('parses saved views tolerantly and upserts by name', () => {
    expect(parseSavedViews('not json')).toEqual([]);
    expect(parseSavedViews('{"a":1}')).toEqual([]);
    const views = parseSavedViews(JSON.stringify([{ name: 'x', state: { q: 'a', filters: [{ field: 'chg24h', op: '<', value: 1 }, { field: 'bad', op: '<', value: 1 }] } }, { nope: 1 }]));
    expect(views).toEqual([{ name: 'x', state: { q: 'a', filters: [{ field: 'chg24h', op: '<', value: 1 }] } }]);
    const up = upsertView(upsertView(views, { name: 'a', state: {} }), { name: 'x', state: { q: 'b' } });
    expect(up.map((v) => [v.name, v.state.q])).toEqual([['a', undefined], ['x', 'b']]);
  });
});
