import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { LifecycleDto, LifecycleRowDto } from '../api/types';
import { PlanPage, heatColor, planRows, referenceRows, splitByExpected } from './plan.page';

const phases = ['day 0–3', 'day 3–7', 'day 7–14', 'day 14–30', 'day 30–60', 'day 60–120', 'day 120+']
  .map((label, index) => ({ index, label, fromDay: 0, toDay: null }));

function item(itemId: number, name: string, medianDiv: number, medianEx: number, opts: Partial<LifecycleRowDto> = {}): LifecycleRowDto {
  return {
    itemId, name, category: 'Currency', nLeagues: 5, typicalVolDivPerDay: 100, pricedInEx: false, peakPhase: 0, troughPhase: 6,
    levels: phases.map((p) => ({ phase: p.index, medianIdx: 100 + p.index * 10, loIdx: 80, hiIdx: 150, medianDiv: 0.01, medianEx: 1.2, n: 5 })),
    moves: [{ from: 1, to: 2, medianDiv, loDiv: -0.5, hiDiv: 0.6, medianEx, loEx: -0.4, hiEx: 0.7, n: 5, agree: 0.8, excluded: 0, expected: medianDiv / 2, confidence: 'high' }],
    ...opts,
  };
}

const dto: LifecycleDto = {
  hardcore: false, phases, leagues: ['Dawn of the Hunt', 'Rise of the Abyssal'],
  currentLeague: 'Rise of the Abyssal', currentAgeDays: 5.2, currentPhase: 1,
  items: [
    item(6, 'Exalted Orb', -0.2, 0, { typicalVolDivPerDay: 5000 }),
    item(30, 'Omen of Light', 0.35, 0.5, { moves: [{ from: 1, to: 2, medianDiv: 0.35, loDiv: -0.5, hiDiv: 0.6, medianEx: 0.5, loEx: -0.4, hiEx: 0.7, n: 5, agree: 0.8, excluded: 1, expected: 0.2, confidence: 'high' }] }),
    item(31, 'Thin Rune', 0.9, 1.0, { typicalVolDivPerDay: 0.5 }),
    item(9, 'Divine Orb', 0, 0.1, { pricedInEx: true, typicalVolDivPerDay: 9000 }),
  ],
};

describe('PlanPage', () => {
  let lifecycle: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    lifecycle = vi.fn().mockResolvedValue(dto);
    const pending = () => Promise.reject(new Error("not in this test"));
    const api: Partial<ApiService> = { lifecycle, leagues: vi.fn().mockResolvedValue([]), backtest: vi.fn(pending), context: vi.fn(pending),
      authConfig: vi.fn(pending), me: vi.fn(pending) } as Partial<ApiService>;
    await TestBed.configureTestingModule({
      imports: [PlanPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: api }],
    }).compileComponents();
  });

  it('defaults to the current phase and lists buys and sells for the next phase', async () => {
    const fixture = TestBed.createComponent(PlanPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(lifecycle).toHaveBeenCalledWith(false, expect.anything());
    expect(el.textContent).toContain('current league Rise of the Abyssal is on day 5');
    expect(el.textContent).toContain('Based on 2 past league(s): Dawn of the Hunt, Rise of the Abyssal');

    expect(el.querySelector('.note.measured')?.textContent).toContain('Measured against holding Divines (Divine = 0%). Expected is after the round-trip cost');
    expect(el.querySelector('.note.measured a')?.getAttribute('href')).toBe('/hold');

    const [ref, buy, sell] = Array.from(el.querySelectorAll('section.panel table.grid')) as HTMLTableElement[];
    // Anchors pinned as reference rows, all in Div: the Divine is 0% there, not its Ex move.
    const refRows = Array.from(ref.querySelectorAll('tbody tr.pin'));
    expect(refRows.map((r) => r.querySelector('td.name a:not(.poedb)')?.textContent?.trim())).toEqual(['Divine Orb', 'Exalted Orb']);
    expect(refRows[0].querySelector('td.num')?.textContent?.trim()).toBe('0%'); // Expected first
    expect(refRows[1].querySelector('td.num')?.textContent?.trim()).toBe('-10%');
    expect(refRows[1].textContent).toContain('-20%'); // the raw median, a detail column in Full mode

    const buyNames = Array.from(buy.querySelectorAll('tbody td.name a:not(.poedb)')).map((a) => a.textContent?.trim());
    expect(buyNames).toEqual(['Thin Rune', 'Omen of Light']); // by Expected, desc; anchors only in the reference block
    expect(buy.querySelector('a.poedb')?.getAttribute('href')).toBe('https://poe2db.tw/us/Thin_Rune');
    expect(buy.textContent).toContain('4/5 leagues');
    expect(buy.textContent).toContain('+35%');
    const marks = Array.from(buy.querySelectorAll('.badge.warn')) as HTMLElement[];
    expect(marks.length).toBe(1);
    expect(marks[0].title).toBe('1 league(s) left out for suspect data');

    expect(sell.querySelectorAll('tbody td.name').length).toBe(0);
    expect(sell.textContent).toContain('nothing for this phase pair and filter');

    // heatmap: rows by liquidity, peak marked
    const heatRows = el.querySelectorAll('table.hm tbody tr');
    expect(heatRows.length).toBe(4);
    expect(heatRows[0].textContent).toContain('Divine Orb');
    expect(heatRows[0].querySelectorAll('td.peak').length).toBe(1);
  });

  it('shows the empty state when there are no past leagues', async () => {
    lifecycle.mockResolvedValue({ ...dto, leagues: [], items: [] });
    const fixture = TestBed.createComponent(PlanPage);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No past-league lifecycle data yet');
  });
});

describe('plan helpers', () => {
  it('splitByExpected ranks buys by Expected and sells by the biggest expected loss', () => {
    const rows = planRows(dto.items, 1, 2);
    const { buy, sell } = splitByExpected(rows);
    expect(buy.map((r) => r.item.name)).toEqual(['Thin Rune', 'Omen of Light']);
    expect(sell.map((r) => r.item.name)).toEqual(['Exalted Orb']);
  });

  it('planRows returns nothing for a backwards phase pair', () => {
    expect(planRows(dto.items, 2, 1)).toEqual([]);
    expect(planRows(dto.items, 1, 2).length).toBe(4);
  });

  it('referenceRows lists the anchors present, in Div, in Divine / Exalted / Chaos order', () => {
    const rows = referenceRows(dto.items, 1, 2);
    expect(rows.map((r) => [r.item.name, r.primary])).toEqual([['Divine Orb', 0], ['Exalted Orb', -0.2]]);
    expect(referenceRows(dto.items, 2, 1)).toEqual([]);
  });

  it('heatColor is neutral at 100, red below and green above', () => {
    expect(heatColor(100)).toBe('rgb(70,70,78)');
    expect(heatColor(50)).toBe('rgb(190,60,60)');
    expect(heatColor(400)).toBe('rgb(40,125,62)');
    expect(heatColor(null)).toBe('transparent');
  });
});
