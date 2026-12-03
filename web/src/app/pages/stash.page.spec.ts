import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { HoldingsDto } from '../api/types';
import { STASH_AI_PROMPT, StashPage } from './stash.page';

const empty: HoldingsDto = { items: [], wealthDiv: 0, wealthEx: 0, oldestUpdate: null };
const full: HoldingsDto = {
  items: [
    { itemId: 6, name: 'Exalted Orb', category: 'Currency', qty: 340, priceDiv: 0.0025, valueDiv: 0.85, updatedAt: 1 },
    { itemId: 9, name: 'Divine Orb', category: 'Currency', qty: 12, priceDiv: 1, valueDiv: 12, updatedAt: 1 },
  ],
  wealthDiv: 12.85, wealthEx: 5225, oldestUpdate: 1,
};

describe('StashPage', () => {
  it('reads pasted text, previews it and saves with replace', async () => {
    const parseHoldings = vi.fn().mockResolvedValue({
      items: [{ itemId: 9, name: 'Divine Orb', qty: 12, source: 'divine 12' }, { itemId: 6, name: 'Exalted Orb', qty: 340, source: 'exalted 340' }],
      unknown: ['foo bar 3'],
    });
    const saveHoldings = vi.fn().mockResolvedValue(full);
    const api = {
      holdings: vi.fn().mockResolvedValue(empty), itemNames: vi.fn().mockResolvedValue([]), parseHoldings, saveHoldings,
    } as Partial<ApiService>;
    await TestBed.configureTestingModule({
      imports: [StashPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: api }],
    }).compileComponents();

    const fixture = TestBed.createComponent(StashPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No holdings yet');

    const ta = el.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = 'divine 12, exalted 340, foo bar 3';
    ta.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const btn = (label: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
    btn('Read').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(parseHoldings).toHaveBeenCalledWith('divine 12, exalted 340, foo bar 3');
    expect(el.textContent).toContain('Not recognised (1)');

    btn('Replace all').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(saveHoldings).toHaveBeenCalledWith({ items: [{ itemId: 9, qty: 12 }, { itemId: 6, qty: 340 }], replace: true });
    const names = Array.from(el.querySelectorAll('table.grid tbody td.name')).map((t) => t.textContent?.trim());
    expect(names).toEqual(['Divine Orb', 'Exalted Orb']); // sorted by value
    expect(el.textContent).toContain('12.85 Div');
    expect(el.querySelector('tbody td.name a.poedb')?.getAttribute('href')).toBe('https://poe2db.tw/us/Divine_Orb');
  });

  it('offers the AI prompt for stash screenshots with a Copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const api = { holdings: vi.fn().mockResolvedValue(empty), itemNames: vi.fn().mockResolvedValue([]) } as Partial<ApiService>;
    await TestBed.configureTestingModule({
      imports: [StashPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(StashPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const details = el.querySelector('details.ai') as HTMLDetailsElement;
    expect(details.querySelector('summary')?.textContent).toBe('Have an AI read your stash screenshots');
    const prompt = details.querySelector('textarea.prompt') as HTMLTextAreaElement;
    expect(prompt.readOnly).toBe(true);
    expect(prompt.value).toBe(STASH_AI_PROMPT);
    expect(prompt.value.startsWith("I'm sending screenshots of my Path of Exile 2 stash tabs")).toBe(true);
    expect(prompt.value).toContain('- Skip all equipment (weapons, armour, jewellery, flasks, charms, jewels), uniques included');

    (Array.from(details.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Copy') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledWith(STASH_AI_PROMPT);
    expect(details.textContent).toContain('Copied.');
    vi.unstubAllGlobals();
  });
});
