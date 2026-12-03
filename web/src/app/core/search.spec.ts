import { matchesAll, searchTerms } from './search';

describe('search', () => {
  it('matches every word in any order, ignoring case', () => {
    expect(searchTerms('  Greater  ESSENCE ')).toEqual(['greater', 'essence']);
    expect(matchesAll(searchTerms('essence greater'), 'Greater Essence of Haste', 'Currency')).toBe(true);
    expect(matchesAll(searchTerms('essence rune'), 'Greater Essence of Haste', 'Currency')).toBe(false);
    expect(matchesAll(searchTerms('soulcores'), 'Rune Stun', 'SoulCores')).toBe(true);
    expect(matchesAll([], 'anything')).toBe(true);
  });
});
