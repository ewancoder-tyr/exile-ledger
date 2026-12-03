import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { ContextDto, StoreDto, StoreRowDto } from '../api/types';
import { HoldPage, pinAnchors } from './hold.page';

function r(itemId: number, name: string, over: Partial<StoreRowDto> = {}): StoreRowDto {
  return { itemId, name, category: 'Currency', anchor: false, vsDiv: 0, vsEx: 0, vsChaos: 0, vsBasket: 0, loVsDiv: 0, hiVsDiv: 0,
    netVsDiv: 0, n: 5, agree: 1, vol24hDiv: 1000, liquid: true, best: false, caveat: null, movedSoFar: null, expected: 0, worstNet: 0,
    confidence: 'high', ...over };
}

const context = { horizon: 'Campaign done (day 10)' } as ContextDto;
const best = r(366, 'Ancient Collarbone', { vsDiv: 4.13, vsEx: 12.1, vsChaos: 1.05, vsBasket: 4.12, netVsDiv: 3.9, loVsDiv: 3.45, hiVsDiv: 4.25,
  n: 3, best: true, vol24hDiv: 14465, expected: 1.6, worstNet: 3.25 });
const dto: StoreDto = {
  context, from: 'day 0–3', to: 'day 7–14', switchCost: 0.04455, basketLeagues: 5, basketItems: 337, best,
  verdict: 'Ancient Collarbone beat holding Divines in every one of 3 past leagues.',
  rows: [
    r(33, 'Soul Core of Tacati', { category: 'Soul Cores', vsDiv: 3.09, vsBasket: 5.7, vol24hDiv: 124, expected: 1.61, worstNet: 1.3 }),
    best,
    r(316, "Hinekora's Lock", { category: 'Fragments', vsDiv: -0.3, vsBasket: -0.5, liquid: false, vol24hDiv: 2, expected: -0.2, worstNet: -0.5 }),
    r(2, 'Chaos Orb', { anchor: true, vsDiv: 0.88, vsBasket: 0.69, agree: 0.6 }),
    r(9, 'Divine Orb', { anchor: true, vsDiv: 0, vsEx: 1.56, vsChaos: -0.47, vsBasket: 0.26 }),
    r(6, 'Exalted Orb', { anchor: true, vsDiv: -0.61, vsBasket: -0.4, agree: 0 }),
  ],
};

const pending = () => Promise.reject(new Error("not in this test"));

describe('HoldPage', () => {
  let store: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    store = vi.fn().mockResolvedValue(dto);
    await TestBed.configureTestingModule({
      imports: [HoldPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: { store, leagues: vi.fn().mockResolvedValue([]), context: vi.fn(pending),
        authConfig: vi.fn(pending), me: vi.fn(pending) } as Partial<ApiService> }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(HoldPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const names = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('tbody tr')).map((t) => t.querySelector('td.name')?.textContent?.replace(/\s+/g, ' ').trim());

  it('shows the verdict, span, switching cost, basket note and the unvalidated label', async () => {
    const { el } = await render();
    expect(store).toHaveBeenCalled();
    expect(el.querySelector('.verdict')?.textContent).toContain('Ancient Collarbone beat holding Divines');
    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain("'In Div' 0% means 'as good as holding Divines'");
    expect(text).toContain('day 0–3 → day 7–14');
    expect(text).toContain('switching cost4.5% round trip');
    expect(text).toContain('purchasing power = against a volume-weighted basket of 337 items, 5 past leagues');
    expect(el.querySelector('.label-tag')?.textContent).toBe('unvalidated');
  });

  it('pins the anchors on top (Divine, Exalted, Chaos) and highlights the best row', async () => {
    const { el } = await render();
    const pinned = Array.from(el.querySelectorAll('tbody tr.pin')) as HTMLElement[];
    expect(pinned.map((t) => t.querySelector('td.name')?.textContent?.replace(/\s+/g, ' ').trim()))
      .toEqual(['Divine Orb anchor', 'Exalted Orb anchor', 'Chaos Orb anchor']);
    expect(pinned[2].classList.contains('last')).toBe(true);
    const divCells = Array.from(pinned[0].querySelectorAll('td.num')).map((c) => c.textContent?.trim());
    expect(divCells.slice(2, 6)).toEqual(['0%', '+156%', '-47%', '+26%']); // in Div, Ex, Chaos, purchasing power (after Worst league, Expected)
    expect(pinned[0].querySelector('td.agree')?.textContent?.trim()).toBe('—'); // "beat Div" is meaningless for the Divine itself
    expect(pinned[1].querySelector('td.agree')?.textContent?.trim()).toBe('0/5');

    // the rest, safest first: by the worst past league after costs
    expect(names(el).slice(3)).toEqual(['Ancient Collarbone best', 'Soul Core of Tacati', "Hinekora's Lock"]);
    expect(el.querySelector('.rank')?.textContent).toContain('Ranked by the worst past league after costs');
    const bestRows = el.querySelectorAll('tbody tr.best');
    expect(bestRows.length).toBe(1);
    expect(bestRows[0].textContent).toContain('Ancient Collarbone');
    expect(bestRows[0].querySelector('td.num')?.className).toContain('up');
    expect(el.querySelector('tbody tr:last-child .tag.thin')?.textContent).toBe('thin');
    expect(el.querySelector('tbody tr:last-child a.poedb')?.getAttribute('href')).toBe('https://poe2db.tw/us/Hinekoras_Lock');
  });

  it('sorts and searches the rest while the anchors stay pinned', async () => {
    const { fixture, el } = await render();
    const header = (label: string) => Array.from(el.querySelectorAll('thead th')).find((t) => t.textContent?.trim().startsWith(label)) as HTMLElement;
    header('In Div').click();
    fixture.detectChanges();
    expect(names(el).slice(3, 5)).toEqual(['Ancient Collarbone best', 'Soul Core of Tacati']);
    header('In Div').click();
    fixture.detectChanges();
    expect(names(el)[3]).toBe("Hinekora's Lock");

    const search = el.querySelector('input[type=search]') as HTMLInputElement;
    search.value = 'soul';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names(el)).toEqual(['Divine Orb anchor', 'Exalted Orb anchor', 'Chaos Orb anchor', 'Soul Core of Tacati']);

    search.value = 'nothing like this';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('no other item matches');
    expect(el.querySelectorAll('tbody tr.pin').length).toBe(3);
  });

  it('tags a row with a patch caveat, the text in its tooltip', async () => {
    const caveat = 'Patch 1.0.0: reworked; past leagues may not apply';
    store.mockResolvedValue({ ...dto, rows: dto.rows.map((x) => (x.itemId === 316 ? { ...x, caveat } : x)) });
    const { el } = await render();
    const tags = el.querySelectorAll<HTMLElement>('.caveat-tag');
    expect(tags.length).toBe(1);
    expect(tags[0].textContent).toBe('patch');
    expect(tags[0].title).toBe(caveat);
    expect(tags[0].closest('tr')!.textContent).toContain("Hinekora's Lock");
  });

  it('pinAnchors splits anchors (in Divine / Exalted / Chaos order) from the rest', () => {
    const { pinned, rest } = pinAnchors(dto.rows);
    expect(pinned.map((x) => x.name)).toEqual(['Divine Orb', 'Exalted Orb', 'Chaos Orb']);
    expect(rest.map((x) => x.name)).toEqual(['Soul Core of Tacati', 'Ancient Collarbone', "Hinekora's Lock"]);
  });
});
