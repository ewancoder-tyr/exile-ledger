import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DECISIONS, FEATURES, HelpPage, QUESTIONS } from '../pages/help.page';
import { GLOSSARY, glossaryList, term } from './glossary';
import { initialOpen, PageHelpComponent } from './page-help.component';
import { PAGES, pageHelp } from './registry';
import { TipService } from './tip';
import { TourService } from './tour';

// The specs run in Node; the app's tsconfig has no Node types, so the two modules are loaded untyped.
interface Fs { readFileSync(p: string, enc: 'utf8'): string; readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[] }
declare const process: { cwd(): string };
let fs: Fs;
let join: (...p: string[]) => string;
beforeAll(async () => {
  fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as Fs;
  join = ((await import(/* @vite-ignore */ 'node:' + 'path')) as { join: typeof join }).join;
});

/** Every .ts source under src/app except specs, with its text. */
function sources(): { file: string; text: string }[] {
  const { readFileSync, readdirSync } = fs;
  const root = join(process.cwd(), 'src', 'app');
  const out: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts')) out.push({ file: p, text: readFileSync(p, 'utf8') });
    }
  };
  walk(root);
  return out;
}

describe('help content', () => {
  it('has a page help for every routed page, keys unique', () => {
    const keys = PAGES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of ['today', 'decide', 'loot', 'stash', 'overview', 'market', 'uniques', 'item', 'plan', 'hold', 'track-record', 'longterm', 'settings', 'data']) {
      expect(pageHelp(k), k).not.toBeNull();
    }
  });

  it('every page has a question, how-to, a tour and scenarios', () => {
    for (const p of PAGES) {
      expect(p.question.length, p.key).toBeGreaterThan(10);
      expect(p.howTo.length, p.key).toBeGreaterThanOrEqual(3);
      expect(p.steps.length, p.key).toBeGreaterThanOrEqual(3);
      expect(p.scenarios.length, p.key).toBeGreaterThanOrEqual(2);
    }
  });

  it('every tour and scenario target is a data-help attribute in some template', () => {
    const all = sources().map((s) => s.text).join('\n');
    // Literal attributes, and quoted targets in bound ones ([attr.data-help]="x ? 'page.part' : …").
    const present = new Set([...all.matchAll(/data-help="([^"]+)"/g)].map((m) => m[1]));
    for (const m of all.matchAll(/\[attr\.data-help\]="([^"]+)"/g)) for (const q of m[1].matchAll(/'([a-z-]+\.[a-z-]+)'/g)) present.add(q[1]);
    for (const p of PAGES) {
      const targets = [...p.steps.map((s) => s.target), ...p.scenarios.flatMap((s) => (s.show ?? []).map((x) => (typeof x === 'string' ? x : x.target)))];
      for (const t of targets) expect(present.has(t), `${p.key}: ${t}`).toBe(true);
    }
  });

  it('every literal appTerm key in a template resolves', () => {
    for (const s of sources().filter((x) => !/[\\/]help[\\/]/.test(x.file))) {
      for (const m of s.text.matchAll(/\sappTerm="([^"]+)"/g)) expect(term(m[1]), `${s.file}: ${m[1]}`).not.toBeNull();
      for (const m of s.text.matchAll(/\bterm: '([^']+)'/g)) expect(term(m[1]), `${s.file}: ${m[1]}`).not.toBeNull();
    }
  });

  it('the Help page links only to known pages', () => {
    for (const x of [...QUESTIONS.map((q) => q.page), ...DECISIONS.map((d) => d.where), ...FEATURES.map((f) => f.page)]) {
      expect(pageHelp(x), x).not.toBeNull();
    }
  });

  it('the glossary lists core and page terms, alphabetically', () => {
    const l = glossaryList();
    expect(l.length).toBeGreaterThanOrEqual(Object.keys(GLOSSARY).length);
    expect(l.map((x) => x.t.term)).toEqual([...l.map((x) => x.t.term)].sort((a, b) => a.localeCompare(b)));
    expect(term('rsi')?.use).toContain('70');
    expect(term('no-such-term')).toBeNull();
  });
});

describe('help widgets', () => {
  beforeEach(() => localStorage.clear());

  it('opens a page help on the first visit, then remembers the choice', () => {
    expect(initialOpen('today', localStorage)).toBe(true);
    localStorage.setItem('help.open.today', '0');
    expect(initialOpen('today', localStorage)).toBe(false);
  });

  it('guides start hidden behind a pill; opened, the help bar starts its page tour', () => {
    localStorage.removeItem('view.help');
    TestBed.configureTestingModule({ imports: [PageHelpComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(PageHelpComponent);
    f.componentRef.setInput('key', 'today');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain(pageHelp('today')!.question);
    (el.querySelector('button.pill') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.textContent).toContain(pageHelp('today')!.question);
    (el.querySelector('button.tour') as HTMLButtonElement).click();
    const t = TestBed.inject(TourService).tour();
    expect(t?.steps.length).toBe(pageHelp('today')!.steps.length);
  });

  it('tour steps forward and back, and ends after the last step', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const s = TestBed.inject(TourService);
    s.start('t', [{ target: 'a', title: 'A', text: '' }, { target: 'b', title: 'B', text: '' }]);
    s.back();
    expect(s.tour()?.index).toBe(0);
    s.next();
    expect(s.tour()?.index).toBe(1);
    s.next();
    expect(s.tour()).toBeNull();
  });

  it('tooltips stack: leaving a nested term brings back the outer one', () => {
    const s = new TipService();
    const rect = new DOMRect();
    const outer = {}, inner = {};
    s.show(outer, { term: term('rsi'), note: null, rect }, 0);
    s.show(inner, { term: term('nEff'), note: null, rect }, 0);
    s.hide(inner);
    expect(s.tip()?.term?.term).toBe(term('rsi')!.term);
    s.hide(outer);
    expect(s.tip()).toBeNull();
  });

  it('the Help page renders every page and the glossary', async () => {
    TestBed.configureTestingModule({ imports: [HelpPage], providers: [provideRouter([])] });
    const f = TestBed.createComponent(HelpPage);
    f.detectChanges();
    await f.whenStable();
    const t = (f.nativeElement as HTMLElement).textContent!;
    for (const p of PAGES) expect(t, p.key).toContain(p.title);
    expect(t).toContain(term('nEff')!.term);
  });
});
