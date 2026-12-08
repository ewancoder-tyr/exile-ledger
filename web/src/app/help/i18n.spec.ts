import type { PageHelp, Scenario, Term, TourStep } from './help.types';
import { GLOSSARY_EN } from './glossary';
import { GLOSSARY_RU } from './glossary.ru';
import { MARKET_PAGES_EN, MARKET_TERMS_EN } from './pages/market';
import { MARKET_PAGES_RU, MARKET_TERMS_RU } from './pages/market.ru';
import { PLAY_PAGES_EN, PLAY_TERMS_EN } from './pages/play';
import { PLAY_PAGES_RU, PLAY_TERMS_RU } from './pages/play.ru';
import { RESEARCH_PAGES_EN, RESEARCH_TERMS_EN } from './pages/research';
import { RESEARCH_PAGES_RU, RESEARCH_TERMS_RU } from './pages/research.ru';
import { SETUP_PAGES_EN, SETUP_TERMS_EN } from './pages/setup';
import { SETUP_PAGES_RU, SETUP_TERMS_RU } from './pages/setup.ru';
import { TOOLS_EN } from './tools';
import { TOOLS_RU } from './tools.ru';

/**
 * The Russian help is a sibling of the English one and must have the same shape: the tours, "Show me" buttons and
 * links are driven by keys, targets and routes, so any drift would point at the wrong thing in one language only.
 */
const PAGE_SETS: readonly [string, readonly PageHelp[], readonly PageHelp[]][] = [
  ['play', PLAY_PAGES_EN, PLAY_PAGES_RU],
  ['market', MARKET_PAGES_EN, MARKET_PAGES_RU],
  ['research', RESEARCH_PAGES_EN, RESEARCH_PAGES_RU],
  ['setup', SETUP_PAGES_EN, SETUP_PAGES_RU],
];

const TERM_SETS: readonly [string, Readonly<Record<string, Term>>, Readonly<Record<string, Term>>][] = [
  ['glossary', GLOSSARY_EN, GLOSSARY_RU],
  ['play', PLAY_TERMS_EN, PLAY_TERMS_RU],
  ['market', MARKET_TERMS_EN, MARKET_TERMS_RU],
  ['research', RESEARCH_TERMS_EN, RESEARCH_TERMS_RU],
  ['setup', SETUP_TERMS_EN, SETUP_TERMS_RU],
];

const showTargets = (s: Scenario) => (s.show ?? []).map((x: string | TourStep) => (typeof x === 'string' ? x : x.target));
const showKinds = (s: Scenario) => (s.show ?? []).map((x: string | TourStep) => typeof x);

/** Every string in a value, with its path, for the "nothing left empty" check. */
function strings(v: unknown, path: string): [string, string][] {
  if (typeof v === 'string') return [[path, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => strings(x, `${path}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => strings(x, `${path}.${k}`));
  return [];
}

describe('help translations', () => {
  for (const [name, en, ru] of PAGE_SETS) {
    describe(`${name} pages`, () => {
      it('have the same pages, routes and groups in the same order', () => {
        expect(ru.map((p) => p.key)).toEqual(en.map((p) => p.key));
        expect(ru.map((p) => p.route)).toEqual(en.map((p) => p.route));
        expect(ru.map((p) => p.group)).toEqual(en.map((p) => p.group));
        expect(ru.map((p) => !!p.personal)).toEqual(en.map((p) => !!p.personal));
      });

      it('have the same how-to length, tour targets, scenarios and related routes', () => {
        en.forEach((e, i) => {
          const r = ru[i];
          if (!r) return; // reported by the test above
          expect(r.howTo.length, `${e.key}: howTo`).toBe(e.howTo.length);
          expect(r.steps.map((s) => s.target), `${e.key}: tour`).toEqual(e.steps.map((s) => s.target));
          expect(r.scenarios.length, `${e.key}: scenarios`).toBe(e.scenarios.length);
          e.scenarios.forEach((s, j) => {
            const rs = r.scenarios[j];
            if (!rs) return;
            expect(showTargets(rs), `${e.key}: scenario ${j + 1} show`).toEqual(showTargets(s));
            expect(showKinds(rs), `${e.key}: scenario ${j + 1} show kinds`).toEqual(showKinds(s));
          });
          expect((r.related ?? []).map((x) => x.route), `${e.key}: related`).toEqual((e.related ?? []).map((x) => x.route));
        });
      });

      it('leave no Russian text empty', () => {
        for (const [path, s] of strings(ru, name)) expect(s.trim(), path).not.toBe('');
      });
    });
  }

  for (const [name, en, ru] of TERM_SETS) {
    describe(`${name} terms`, () => {
      it('have the same keys, each with a "use" exactly where the English has one', () => {
        expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
        for (const k of Object.keys(en)) expect(ru[k]?.use === undefined, `${name}.${k}: use`).toBe(en[k].use === undefined);
      });

      it('leave no Russian text empty', () => {
        for (const [path, s] of strings(ru, name)) expect(s.trim(), path).not.toBe('');
      });
    });
  }

  describe('tools guide', () => {
    it('has the same tools, links, routes and list lengths', () => {
      expect(TOOLS_RU.tools.map((x) => [x.key, x.url])).toEqual(TOOLS_EN.tools.map((x) => [x.key, x.url]));
      expect(TOOLS_RU.who.map((x) => x.route)).toEqual(TOOLS_EN.who.map((x) => x.route));
      expect(TOOLS_RU.here.map((x) => x.route)).toEqual(TOOLS_EN.here.map((x) => x.route));
      expect([TOOLS_RU.filter.length, TOOLS_RU.hotkeys.length]).toEqual([TOOLS_EN.filter.length, TOOLS_EN.hotkeys.length]);
      TOOLS_EN.tools.forEach((e, i) => {
        const r = TOOLS_RU.tools[i];
        expect([r.install.length, r.firstRun.length, r.features.length, r.tips.length], e.key)
          .toEqual([e.install.length, e.firstRun.length, e.features.length, e.tips.length]);
        expect(r.features.map((f) => f.keys === undefined), `${e.key}: keys`).toEqual(e.features.map((f) => f.keys === undefined));
      });
    });

    it('leaves no Russian text empty', () => {
      for (const [path, s] of strings(TOOLS_RU, 'tools')) expect(s.trim(), path).not.toBe('');
    });
  });
});
