import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { CompareDto, ContextDto, DecideDto, DecideRowDto } from '../api/types';
import { ViewService } from '../core/view.service';
import { DecidePage, anchorKeys, compareSpec } from './decide.page';

function r(key: string, name: string, decision: string, label: string, over: Partial<DecideRowDto> = {}): DecideRowDto {
  return { key, kind: 'currency', itemId: null, name, baseType: null, group: 'Currency', priceDiv: 1, priceEx: 100, decision, label,
    reason: `${name} reason`, moveDiv: null, loDiv: null, hiDiv: null, n: null, agree: null, vsBasket: null, sellAt: null, liquid: true,
    liquidity: null, held: null, heldValueDiv: null, suspect: null, icon: null, uniqueKey: null,
    expected: 0.2, net: 0.1, worstNet: 0.05, confidence: 'medium', vol24hDiv: null, caveat: null, ...over };
}

const rows = [
  r('c:9', 'Divine Orb', 'Store', 'Store of value', { itemId: 9, vsBasket: 0.26 }),
  r('c:6', 'Exalted Orb', 'SellNow', 'Sell now', { itemId: 6, priceDiv: 0.012, moveDiv: -0.61, n: 5, vsBasket: -0.51, held: 300, heldValueDiv: 3.6 }),
  r('c:2', 'Chaos Orb', 'SellLater', 'Hold, sell later', { itemId: 2, sellAt: 'day 7–14' }),
  r('u:Headhunter|Heavy Belt', 'Headhunter', 'Buy', 'Buy / invest', { kind: 'unique', baseType: 'Heavy Belt', priceDiv: 31.7, vsBasket: 1.2,
    caveat: 'Patch 1.0.0 (nerf): Nerfed in 1.0.' }),
  r('b:Heavy Belt|82', 'Heavy Belt', 'Check', 'Check by hand', { kind: 'base', priceDiv: null, expected: null }),
];
const dto: DecideDto = {
  context: { horizon: 'Campaign done (day 10)' } as ContextDto, from: 'day 0–3', to: 'day 7–14', horizon: 'Campaign done (day 10)',
  divVsBasket: 0.26, minSellDiv: 0.12, exPerDiv: 83, priceLeague: 'past leagues', priceBasis: 'past leagues at day 0–3',
  summary: 'Over day 0–3 → day 7–14, Divines usually gain 26% of purchasing power.',
  counts: [{ decision: 'Buy', label: 'Buy / invest', count: 1 }, { decision: 'SellNow', label: 'Sell now', count: 1 },
    { decision: 'SellLater', label: 'Hold, sell later', count: 1 }, { decision: 'Store', label: 'Store of value', count: 1 },
    { decision: 'Check', label: 'Check by hand', count: 1 }],
  rows, rules: [{ appliesTo: 'rare amulet', rule: '+levels to skills', verdict: 'Check by hand', confidence: 'medium', source: 'https://example.org' }],
  thresholds: { minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 },
  defaults: { minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 },
};
const cmp: CompareDto = {
  phases: ['day 0–3', 'day 3–7'], days: [1.5, 5], divPower: [100, 97], note: 'note',
  series: [
    { key: 'c:9', name: 'Divine Orb', priceDiv: [1, 1], power: [100, 97], leagues: [5, 5] },
    { key: 'c:6', name: 'Exalted Orb', priceDiv: [0.012, 0.01], power: [100, null], leagues: [5, 5] },
  ],
};

describe('DecidePage', () => {
  let decide: ReturnType<typeof vi.fn>;
  let compare: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    localStorage.clear();
    decide = vi.fn().mockResolvedValue(dto);
    compare = vi.fn().mockResolvedValue(cmp);
    await TestBed.configureTestingModule({
      imports: [DecidePage],
      providers: [provideRouter([]), { provide: ApiService, useValue: { decide, compare, context: vi.fn().mockResolvedValue(dto.context) } as Partial<ApiService> }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(DecidePage);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const names = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('tbody tr td.name')).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());

  it('lists every kind of asset in verdict order with its reason and summary', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Divines usually gain 26% of purchasing power');
    const n = names(el);
    expect(n[0]).toContain('Headhunter');
    expect(n[1]).toContain('Exalted Orb');
    expect(n.at(-1)).toContain('Heavy Belt');
    expect(el.textContent).toContain('Exalted Orb reason');
    expect(el.textContent).toContain('+levels to skills');
  });

  it('tags a row a patch changed, with the note on hover', async () => {
    const { el } = await render();
    const tags = Array.from(el.querySelectorAll<HTMLElement>('td.name .caveat-tag'));
    expect(tags.length).toBe(1);
    expect(tags[0].title).toBe('Patch 1.0.0 (nerf): Nerfed in 1.0.');
    expect(tags[0].closest('td')?.textContent).toContain('Headhunter');
  });

  it('filters by verdict, kind and holdings', async () => {
    const { fixture, el } = await render();
    const tab = Array.from(el.querySelectorAll('.tabs button')).find((b) => b.textContent?.includes('Sell now')) as HTMLButtonElement;
    tab.click();
    fixture.detectChanges();
    expect(names(el)).toHaveLength(1);
    expect(names(el)[0]).toContain('Exalted Orb');
  });

  it('compares the three anchors by default and draws the Divine in its own colour', async () => {
    await render();
    expect(compare).toHaveBeenCalledWith(['c:9', 'c:6', 'c:2'], expect.anything());
    expect(anchorKeys(rows)).toEqual(['c:9', 'c:6', 'c:2']);
    const spec = compareSpec(cmp, 'c:9');
    expect(spec.series).toHaveLength(2);
    expect(spec.series[0].kind === 'line' && spec.series[0].width).toBe(3);
    expect(spec.series[1].kind === 'line' && spec.series[1].data).toHaveLength(1); // null points are dropped
  });

  it('shows Expected and the rules in force; Focus mode hides check/vendor rows with a way back', async () => {
    const { fixture, el } = await render();
    expect(decide).toHaveBeenCalledWith(expect.anything());
    expect(el.querySelector('thead')?.textContent).toContain('Expected');
    expect(el.textContent).toContain('Rules in force');
    expect(names(el).some((n) => n?.startsWith('Heavy Belt'))).toBe(true);
    TestBed.inject(ViewService).setMode('focus');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(names(el).some((n) => n?.startsWith('Heavy Belt'))).toBe(false);
    expect(el.textContent).toContain('1 row hidden');
    expect(el.querySelector('thead')?.textContent).not.toContain('Purchasing power');
  });
});
