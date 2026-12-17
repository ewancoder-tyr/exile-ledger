import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { ScreenerDto, ScreenerRowDto } from '../api/types';
import { ViewService } from '../core/view.service';
import { MarketPage } from './market.page';

/** The context bar's state, without the API calls behind it. */
function viewStub() {
  const mode = signal<'full' | 'focus'>('full');
  return {
    mode, focus: computed(() => mode() === 'focus'), setMode: (m: 'full' | 'focus') => mode.set(m), key: signal('k'), q: signal({}),
    league: signal(null), ctx: signal(null), customSpan: signal(false), helpOn: signal(true), from: signal(null), to: signal(null),
    rules: signal({ minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 }),
    minVol: signal(20), perDiv: signal(1),
  };
}

function row(itemId: number, name: string, category: string, vol: number, chg24h: number, median: number | null, excluded = 0): ScreenerRowDto {
  return {
    row: {
      itemId, name, path: 'p', category, mapped: true, hour: 1000, priceDiv: 1, priceEx: 400, chg1h: 0, chg24h, chg7d: 0,
      vol24hDiv: vol, vol24hEx: 0, vol24hItem: 0, hoursTraded24h: 24, stock: 0, stockChg24h: null, zValue: null, rsi14: null,
      confidence: 1, pricedInEx: false, spark: [],
    },
    dropLevel: 10,
    prior: median === null ? null : {
      median, lo: -0.5, hi: 0.9, n: 5, agree: 0.8, excluded, from: 'day 3–7', to: 'day 7–14', expected: median / 2, net: median, worstNet: -0.5, confidence: 'high',
    },
  };
}

const dto: ScreenerDto = {
  horizon: 'day 14', basis: 'Past leagues, day 3–7 → day 7–14',
  rows: [row(1, 'Omen of Light', 'Omens', 100, -0.3, 0.4, 1), row(2, 'Thin Rune', 'Runes', 5, 0.1, -0.25), row(3, 'Chaos Orb', 'Currency', 900, 0.05, null)],
};

describe('MarketPage', () => {
  let view: ReturnType<typeof viewStub>;
  beforeEach(async () => {
    view = viewStub();
    localStorage.clear();
    const api = {
      screener: vi.fn().mockResolvedValue(dto),
      leagues: vi.fn().mockResolvedValue([{ id: 7, name: 'Test', kind: 'challenge', hardcore: false, start: 0, firstHour: 0, lastHour: 0, active: true, isDefault: true, end: null }]),
    } as Partial<ApiService>;
    await TestBed.configureTestingModule({
      imports: [MarketPage],
      providers: [provideRouter([{ path: 'market', component: MarketPage }]), { provide: ApiService, useValue: api }, { provide: ViewService, useValue: view }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(MarketPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }
  const names = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody td.name a:not(.poedb)')).map((a) => a.textContent?.trim());

  it('shows horizon and basis, prior columns and the data-quality badge', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('your horizon: day 14');
    expect(el.textContent).toContain('Past leagues, day 3–7 → day 7–14');
    expect(names(el)).toEqual(['Chaos Orb', 'Omen of Light', 'Thin Rune']); // by volume
    const badges = Array.from(el.querySelectorAll('tbody .badge.warn')) as HTMLElement[];
    expect(badges.map((b) => b.title)).toEqual(['1 league(s) left out for suspect data']);
    expect(el.textContent).toContain('+20%'); // Expected (the shared headline)
    expect(el.textContent).toContain('+40%'); // raw median, a detail column shown in Full mode
    expect(el.textContent).toContain('4/5');
  });

  it('applies a preset, groups by category and writes the state to the URL', async () => {
    const { fixture, el } = await render();
    const select = el.querySelector('.views select') as HTMLSelectElement;
    select.value = 'p:Liquid movers';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(names(el)).toEqual(['Omen of Light', 'Chaos Orb']); // vol ≥ 50, by |24h|
    expect(el.querySelector('.chips')?.textContent).toContain('Vol 24h (Div) ≥ 50');

    (el.querySelector('.controls input[type=checkbox]') as HTMLInputElement).dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const groups = Array.from(el.querySelectorAll('tr.grp')).map((t) => t.textContent?.replace(/\s+/g, ' ').trim());
    expect(groups).toEqual(['▾ Currency1', '▾ Omens1']);

    await fixture.whenStable();
    const url = TestBed.inject(Router).url;
    expect(decodeURIComponent(url)).toContain('f=vol24hDiv>=50');
    expect(url).toContain('sort=-absChg24h');
    expect(url).toContain('group=1');
  });

  it('links each name to poe2db without triggering the row navigation', async () => {
    const { el } = await render();
    const link = el.querySelector('tbody tr a.poedb') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://poe2db.tw/us/Chaos_Orb');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.title).toBe('Open on poe2db');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    link.addEventListener('click', (e) => e.preventDefault()); // jsdom would try to open the URL
    link.click();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows every column in Full mode and the picked ones in Focus, hiding thin markets', async () => {
    const { fixture, el } = await render();
    const heads = () => Array.from(el.querySelectorAll('thead th')).map((t) => t.textContent?.trim().replace(/\s*[▲▼]$/, ''));
    expect(heads()).toContain('RSI');
    view.setMode('focus');
    fixture.detectChanges();
    expect(heads()).not.toContain('RSI'); // a detail column
    expect(heads()).toContain('Expected');
    expect(names(el)).toEqual(['Chaos Orb', 'Omen of Light']); // Thin Rune trades under the 20 Div/day rule
    expect(el.textContent).toContain('1 row hidden');
  });

  it('hides columns in Focus mode and persists the choice', async () => {
    view.setMode('focus');
    const { fixture, el } = await render();
    const boxes = Array.from(el.querySelectorAll('details.cols input[type=checkbox]')) as HTMLInputElement[];
    boxes[1].dispatchEvent(new Event('change')); // Category
    fixture.detectChanges();
    expect(Array.from(el.querySelectorAll('thead th')).map((t) => t.textContent?.trim())).not.toContain('Category');
    await fixture.whenStable();
    expect(localStorage.getItem('exile-ledger.market.cols')).not.toContain('category');
  });
});
