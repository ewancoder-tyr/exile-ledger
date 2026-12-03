import { describe, expect, it } from 'vitest';
import { term } from '../glossary';
import { SETUP_PAGES, SETUP_TERMS } from './setup';

/** Term keys used by appTerm in the setup pages and the shared widgets. */
const USED_TERMS = [
  'plannedLeague', 'plannedStart', 'horizon', 'milestone', 'stopDay', 'objective', 'characterLevel', 'actionsPerSession', 'exReserve',
  'lootThreshold', 'telegram', 'push', 'dataSource', 'sourceState', 'newestData', 'lastRun', 'refreshEvery', 'holes',
  'state_ok', 'state_behind', 'state_failing', 'state_waiting', 'newestHour', 'dataAge', 'pastLeagueLine', 'currentLeagueLine',
  'range', 'median', 'div', 'ex', 'chg', 'vol24h', 'spark', 'trackRecord', 'fewChecks', 'unvalidated', 'span', 'predicted', 'actual',
  'result', 'pickList', 'pickSide', 'pickGain', 'paidOff', 'adviceNow', 'launchPlaybook', 'anchor', 'adviceBuy', 'adviceSell',
  'margin', 'factors',
];

describe('setup help', () => {
  it('scenario targets exist among the page steps', () => {
    for (const p of SETUP_PAGES) {
      const targets = new Set(p.steps.map((s) => s.target));
      for (const s of p.scenarios) for (const x of s.show ?? []) {
        expect(targets.has(typeof x === 'string' ? x : x.target), `${p.key}: ${s.title}`).toBe(true);
      }
    }
  });

  it('every term used resolves', () => {
    for (const k of [...USED_TERMS, ...Object.keys(SETUP_TERMS)]) expect(term(k), k).not.toBeNull();
  });

  it('step targets are namespaced by page', () => {
    for (const p of SETUP_PAGES) for (const s of p.steps) expect(s.target.startsWith(p.key + '.')).toBe(true);
  });
});
