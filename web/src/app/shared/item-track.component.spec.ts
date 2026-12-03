import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { ItemTrackDto } from '../api/types';
import { acc } from './accuracy.fixture.spec-helper';
import { ItemTrackComponent, shownSpans } from './item-track.component';

const spans = ['day 3–7', 'day 7–14', 'day 14–30', 'day 30–60'].map((to) => acc({ to, summary: `summary ${to}` }));
const track: ItemTrackDto = {
  kind: 'currency', name: 'Orb of Annulment', bySpan: spans,
  points: [
    { league: 'Dawn of the Hunt', from: 'day 0–3', to: 'day 7–14', predicted: 2.39, lo: 0.4, hi: 3, n: 4, agree: 1, actual: 0.62,
      confident: true, directionRight: true, inRange: true, error: -0.52 },
    { league: 'Fate of the Vaal', from: 'day 0–3', to: 'day 30–60', predicted: 0.5, lo: 0.1, hi: 1, n: 4, agree: 1, actual: -0.2,
      confident: true, directionRight: false, inRange: false, error: -0.47 },
  ],
  picks: [{ league: 'Dawn of the Hunt', from: 'day 0–3', to: 'day 7–14', list: 'buy', side: 'buy', expected: 2.39, actual: 0.62, gain: 0.54, hit: true }],
};

describe('shownSpans', () => {
  it('prefers the focus spans, else the first three, all on request', () => {
    expect(shownSpans(spans, [{ from: 'day 0–3', to: 'day 30–60' }], false).map((s) => s.to)).toEqual(['day 30–60']);
    expect(shownSpans(spans, [], false)).toHaveLength(3);
    expect(shownSpans(spans, [{ from: 'x', to: 'y' }], false)).toHaveLength(3);
    expect(shownSpans(spans, [], true)).toHaveLength(4);
  });
});

describe('ItemTrackComponent', () => {
  function setup(api: Partial<ApiService>) {
    TestBed.configureTestingModule({ imports: [ItemTrackComponent], providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    return TestBed.createComponent(ItemTrackComponent);
  }

  it('says so when the item has no checked predictions (404 → null)', async () => {
    const backtestItem = vi.fn().mockResolvedValue(null);
    const f = setup({ backtestItem });
    f.componentRef.setInput('itemId', 7);
    await f.whenStable();
    expect(backtestItem).toHaveBeenCalledWith(7, expect.anything());
    expect((f.nativeElement as HTMLElement).textContent).toContain('No checked predictions for this item');
  });

  it('renders span sentences, the checks of the shown spans and the picks; expands to every span', async () => {
    const f = setup({ backtestItem: vi.fn().mockResolvedValue(track) });
    f.componentRef.setInput('itemId', 29);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.spans li')).toHaveLength(3);
    expect(el.textContent).toContain('summary day 7–14');
    expect(el.textContent).toContain('Each check (1)');
    expect(el.textContent).toContain('+239%');
    expect(el.textContent).toContain('Its past picks (1)');
    el.querySelector<HTMLButtonElement>('.row button')!.click();
    await f.whenStable();
    expect(el.querySelectorAll('.spans li')).toHaveLength(4);
    expect(el.textContent).toContain('Each check (2)');
    expect(el.textContent).toContain('wrong');
  });

  it('asks the unique endpoint with name and base type', async () => {
    const backtestUnique = vi.fn().mockResolvedValue({ ...track, kind: 'unique', picks: [] });
    const f = setup({ backtestUnique });
    f.componentRef.setInput('unique', { name: 'Temporalis', baseType: 'Silk Robe' });
    await f.whenStable();
    expect(backtestUnique).toHaveBeenCalledWith('Temporalis', 'Silk Robe', expect.anything());
    expect((f.nativeElement as HTMLElement).textContent).not.toContain('Its past picks');
  });
});
