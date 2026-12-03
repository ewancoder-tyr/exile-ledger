import { term } from '../glossary';
import { PLAY_PAGES, PLAY_TERMS } from './play';

describe('PLAY_PAGES help', () => {
  it('covers the play pages in order', () => {
    expect(PLAY_PAGES.map((p) => p.key)).toEqual(['today', 'find', 'decide', 'loot', 'stash']);
    for (const p of PLAY_PAGES) expect(p.group).toBe('play');
  });

  it('has unique tour targets prefixed with the page key, and enough content', () => {
    for (const p of PLAY_PAGES) {
      const targets = p.steps.map((s) => s.target);
      expect(new Set(targets).size).toBe(targets.length);
      for (const t of targets) expect(t.startsWith(p.key + '.')).toBe(true);
      expect(p.steps.length).toBeGreaterThanOrEqual(6);
      expect(p.howTo.length).toBeGreaterThanOrEqual(4);
      expect(p.scenarios.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('points every scenario at targets the page tour knows', () => {
    for (const p of PLAY_PAGES) {
      const targets = new Set(p.steps.map((s) => s.target));
      for (const s of p.scenarios) {
        expect(s.show?.length).toBeGreaterThan(0);
        for (const x of s.show ?? []) expect(targets.has(typeof x === 'string' ? x : x.target)).toBe(true);
      }
    }
  });

  it('resolves every play term through the glossary', () => {
    for (const k of Object.keys(PLAY_TERMS)) expect(term(k)).not.toBeNull();
    for (const k of ['vBuy', 'vSellNow', 'vSellLater', 'vStore', 'vSell', 'vCheck', 'vVendor', 'actionKind', 'sellBar', 'youHold'])
      expect(term(k)).not.toBeNull();
  });
});
