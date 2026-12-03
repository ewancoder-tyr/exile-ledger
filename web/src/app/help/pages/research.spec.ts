import { describe, expect, it } from 'vitest';
import { term } from '../glossary';
import { RESEARCH_PAGES, RESEARCH_TERMS } from './research';

/** Term keys the research page templates bind with appTerm; each must resolve. */
const USED_TERMS = [
  // plan
  'phase', 'hcSc', 'heatmap', 'expected', 'confidence', 'index', 'median', 'ex', 'range', 'agree', 'priceThen', 'excluded',
  // hold
  'switchCost', 'purchasingPower', 'thin', 'best', 'anchor', 'caveat', 'movedSoFar', 'div', 'chaos', 'afterCosts', 'leagues',
  'beatDiv', 'vol24h', 'worstNet',
  // track record
  'loo', 'forward', 'directionRight', 'confidentRight', 'band80', 'coverage', 'buyPicks', 'sellPicks', 'holdSwitches', 'checked',
  'fewChecks',
  // long term
  'unvalidated', 'ltHorizon', 'segment', 'leagueEvent', 'events', 'divEx', 'chaosDiv', 'p10', 'p90', 'hit', 'nEff', 'windows',
  'cagr', 'annVol', 'maxDrawdown', 'lastPrice',
];

describe('research help', () => {
  it('lists the four research pages in order', () => {
    expect(RESEARCH_PAGES.map((p) => p.key)).toEqual(['plan', 'hold', 'track-record', 'longterm']);
    expect(RESEARCH_PAGES.every((p) => p.group === 'research')).toBe(true);
  });

  it('points every tour step at a target of its own page', () => {
    for (const p of RESEARCH_PAGES) {
      expect(p.steps.length).toBeGreaterThan(0);
      for (const s of p.steps) expect(s.target.startsWith(p.key + '.')).toBe(true);
    }
  });

  it('refers scenario "show" strings to existing step targets', () => {
    for (const p of RESEARCH_PAGES) {
      const targets = new Set(p.steps.map((s) => s.target));
      for (const sc of p.scenarios) {
        for (const x of sc.show ?? []) {
          const t = typeof x === 'string' ? x : x.target;
          expect(targets.has(t), `${p.key} / ${sc.title}: ${t}`).toBe(true);
        }
      }
    }
  });

  it('resolves every term the templates use', () => {
    for (const k of USED_TERMS) expect(term(k), k).not.toBeNull();
    for (const k of Object.keys(RESEARCH_TERMS)) expect(term(k), k).not.toBeNull();
  });
});
