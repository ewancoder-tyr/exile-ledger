import { term } from '../glossary';
import { MARKET_PAGES, MARKET_TERMS } from './market';

/** Every term key the Overview, Market, Uniques and Item templates use with appTerm / column `term`. */
const USED = ['horizon', 'prior', 'vol24h', 'columnsMenu', 'screenerView', 'filterChip', 'excluded', 'leagueDay', 'anchor', 'chg', 'divEx',
  'chaosDiv', 'activity', 'movers', 'askingPrice', 'poeNinja', 'priceLeague', 'listings', 'levelReq', 'suspect', 'corrupted', 'dropLevel',
  'spark', 'verdict', 'purchasingPower', 'sellAround', 'poe2scout', 'div', 'ex', 'hoursTraded', 'stock', 'stockChg', 'zScore', 'rsi',
  'confidence', 'agree', 'range', 'pricedInEx', 'leagues', 'youHold', 'index', 'interval', 'quote', 'ma', 'vwap', 'executedBand', 'phase',
  'median', 'peak', 'expected', 'worstNet', 'priceConf', 'vStore', 'vBuy', 'vSellNow', 'adviceNow', 'launchPlaybook'];

describe('market help content', () => {
  it('has the five market pages in order', () => {
    expect(MARKET_PAGES.map((p) => p.key)).toEqual(['overview', 'market', 'exchange', 'uniques', 'item']);
    for (const p of MARKET_PAGES) {
      expect(p.group).toBe('market');
      expect(p.steps.length).toBeGreaterThanOrEqual(6);
      expect(p.howTo.length).toBeGreaterThanOrEqual(4);
      expect(p.scenarios.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('points every step and scenario at a target of its own page', () => {
    for (const p of MARKET_PAGES) {
      const targets = new Set(p.steps.map((s) => s.target));
      for (const t of targets) expect(t.startsWith(p.key + '.')).toBe(true);
      for (const sc of p.scenarios) {
        expect(sc.show?.length).toBeTruthy();
        for (const s of sc.show ?? []) expect(targets.has(typeof s === 'string' ? s : s.target)).toBe(true);
      }
    }
  });

  it('resolves every term the market pages use', () => {
    for (const k of [...USED, ...Object.keys(MARKET_TERMS)]) expect(term(k), k).not.toBeNull();
  });
});
