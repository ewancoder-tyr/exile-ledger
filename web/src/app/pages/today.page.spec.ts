import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { DecideDto, DecideRowDto, StoreDto, StoreRowDto, TodayDto } from '../api/types';
import { TodayPage } from './today.page';

const now = Math.floor(Date.now() / 1000);

function dto(over: Partial<TodayDto> = {}): TodayDto {
  return {
    context: {
      profile: { league: null, plannedLeagueName: 'PoE2 1.0', plannedStart: now + 8 * 86400 + 3 * 3600, milestones: [], stopDay: 56,
        objective: 'accumulate', characterLevel: null, actionsPerSession: 3, exReserve: 50, lootMinEx: 10, updatedAt: null },
      league: null, leagueName: 'PoE2 1.0', pending: true, start: now + 8 * 86400 + 3 * 3600 + 60, ageDays: -8.1,
      phaseLabel: 'starts in 8.1 days', horizon: 'Campaign done (day 10)', horizonDay: 10, exPerDiv: 406.6, asOf: null, serverTime: now,
      dataLeagueId: 830, fromPhase: 0, toPhase: 2, spanLabel: 'day 0–3 → day 7–14', customSpan: false,
      thresholds: { minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 },
      defaults: { minSellEx: 10, minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 },
      phases: [], leaguePicked: false, unit: 'div', unitPerDiv: 1,
    },
    basis: 'Past leagues, day 0–3 → day 7–14', basisLeagues: ['Dawn of the Hunt', 'Rise of the Abyssal'],
    wealthDiv: 0, wealthEx: 0, holdingsCount: 0, holdingsUpdated: null, currency: [], actions: [],
    watch: [{ itemId: 33, name: 'Soul Core of Tacati', category: 'Soul Cores', side: 'buy', expectedMove: 1.7, horizon: 'day 0–3 → day 7–14', why: 'Buy / hold' }],
    notes: [],
    ...over,
  };
}

function storeRow(itemId: number, name: string, over: Partial<StoreRowDto> = {}): StoreRowDto {
  return { itemId, name, category: 'Currency', anchor: false, vsDiv: 0, vsEx: 0, vsChaos: 0, vsBasket: 0, loVsDiv: 0, hiVsDiv: 0,
    netVsDiv: 0, n: 5, agree: 1, vol24hDiv: 1000, liquid: true, best: false, caveat: null, movedSoFar: null, expected: 0, worstNet: 0,
    confidence: 'high', ...over };
}

function storeDto(over: Partial<StoreDto> = {}): StoreDto {
  const best = storeRow(366, 'Ancient Collarbone', { vsDiv: 4.1, netVsDiv: 3.9, vsBasket: 4.12, loVsDiv: 3.4, hiVsDiv: 4.2, best: true,
    expected: 1.6, worstNet: 3.25 });
  return {
    context: dto().context, from: 'day 0–3', to: 'day 7–14', switchCost: 0.0446, basketLeagues: 5, basketItems: 337, best,
    verdict: 'Ancient Collarbone beat holding Divines in every one of 3 past leagues.',
    rows: [
      best,
      storeRow(2, 'Chaos Orb', { anchor: true, vsDiv: 0.88, vsBasket: 0.69, expected: 0.05 }),
      storeRow(9, 'Divine Orb', { anchor: true, vsDiv: 0, vsBasket: 0.26 }),
      storeRow(6, 'Exalted Orb', { anchor: true, vsDiv: -0.61, vsBasket: -0.4, expected: -0.51 }),
      storeRow(33, 'Soul Core of Tacati', { category: 'Soul Cores', vsDiv: 3.09, vsBasket: 5.7, liquid: false }),
    ],
    ...over,
  };
}

function row(key: string, name: string, decision: string, label: string, over: Partial<DecideRowDto> = {}): DecideRowDto {
  return { key, kind: 'currency', itemId: Number(key.slice(2)), name, baseType: null, group: 'Currency', priceDiv: 1, priceEx: 400, decision, label,
    reason: 'because', moveDiv: 1, loDiv: 0.5, hiDiv: 2, n: 4, agree: 1, vsBasket: 1, sellAt: null, liquid: true, liquidity: null, held: null,
    heldValueDiv: null, suspect: null, icon: null, uniqueKey: null, expected: 1.6, net: 0.9, worstNet: 0.4, confidence: 'high', vol24hDiv: 100, ...over };
}

function decideDto(): DecideDto {
  const rows = [
    row('c:33', 'Soul Core of Tacati', 'Buy', 'Buy / invest', { expected: 1.61 }),
    row('c:6', 'Exalted Orb', 'SellNow', 'Sell now', { expected: -0.51 }),
    row('c:44', 'Some Rune', 'SellNow', 'Sell now', { expected: -0.3, held: 12 }),
    row('c:9', 'Divine Orb', 'Store', 'Store of value', { expected: 0 }),
    row('c:2', 'Chaos Orb', 'SellLater', 'Hold, sell later', { expected: 0.05 }),
  ];
  return { context: dto().context, from: 'day 0–3', to: 'day 7–14', horizon: null, divVsBasket: 0.26, minSellDiv: 0.02, exPerDiv: 400,
    priceLeague: 'x', priceBasis: 'x', summary: 'x', counts: [], rows, rules: [], thresholds: dto().context.thresholds, defaults: dto().context.defaults };
}

describe('TodayPage', () => {
  let today: ReturnType<typeof vi.fn>;
  let store: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    today = vi.fn();
    store = vi.fn().mockResolvedValue(storeDto());
    const decide = vi.fn().mockResolvedValue(decideDto());
    await TestBed.configureTestingModule({
      imports: [TodayPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: { today, store, decide, context: vi.fn().mockResolvedValue(dto().context) } as Partial<ApiService> }],
    }).compileComponents();
  });

  async function render(d: TodayDto) {
    today.mockResolvedValue(d);
    const fixture = TestBed.createComponent(TodayPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('before launch: one countdown, horizon, span, hold state and the board from Decide', async () => {
    const el = await render(dto());
    expect(el.textContent).toContain('starts in 8 d 3 h');
    expect(el.textContent).not.toContain('starts in 8.1 days');
    expect(el.textContent).toContain('looking ahead to: Campaign done (day 10)');
    expect(el.textContent).toContain('day 0–3 → day 7–14');
    expect(el.textContent).toContain('Nothing to do right now — hold.');
    const board = el.querySelector('[data-help="today.board"]') as HTMLElement;
    expect(board.textContent).toContain('Soul Core of Tacati');
    expect(board.textContent).toContain('+161%');
    expect(board.textContent).toContain('biggest expected loss first');
    expect(board.querySelector('tr.held')?.textContent).toContain('Some Rune');
    const anchors = el.querySelector('[data-help="today.currency"]') as HTMLElement;
    expect(anchors.textContent).toContain('Exalted Orb');
    expect(anchors.textContent).toContain('-51%');
    expect(anchors.textContent).not.toContain('Divine Orb');
  });

  it('renders action cards with gain, skip condition and factors; burn shows the banner', async () => {
    const el = await render(dto({
      context: { ...dto().context, pending: false, ageDays: 4.2, league: { id: 830, name: 'X', kind: 'challenge', hardcore: false, start: now,
        firstHour: now, lastHour: now, active: true, isDefault: true, end: null } as TodayDto['context']['league'] },
      actions: [{ kind: 'convert', itemId: 6, name: 'Exalted Orb', category: 'Currency', qty: 300, priceDiv: 0.0025, valueDiv: 0.75,
        expectedGainDiv: 0.4, expectedMove: -0.6, horizon: 'day 10', instruction: 'Convert 300 × Exalted Orb → Divine',
        skipIf: 'skip if the best offer is below 0.002 Div', why: 'Ex historically falls vs Div',
        factors: [{ name: 'Past leagues', contribution: -0.67, text: '5/5 leagues agree' }] }],
    }));
    expect(el.textContent).toContain('league day 4.2');
    expect(el.querySelector('.card .instr')?.textContent).toContain('Convert 300 × Exalted Orb → Divine');
    expect(el.textContent).toContain('+0.400 Div expected by day 10');
    expect(el.textContent).toContain('Skip if the best offer is below');
    expect(el.textContent).toContain('5/5 leagues agree');
    expect(el.querySelector('.cards')?.textContent).not.toContain('Nothing to do right now');
  });

  it('shows one where-to-keep-your-wealth card: verdict, anchors and the best row', async () => {
    const el = await render(dto({ holdVerdict: 'Ancient Collarbone is the safest place.' }));
    expect(el.querySelectorAll('section.keep').length).toBe(1);
    const card = el.querySelector('section.keep') as HTMLElement;
    expect(card.textContent).toContain('Ancient Collarbone beat holding Divines in every one of 3 past leagues.');
    const rows = Array.from(card.querySelectorAll('.keep-row')).map((r) => r.textContent?.replace(/\s+/g, ''));
    expect(rows[0]).toBe('DivineOrbExpected0%purchasingpower+26%');
    expect(rows[1]).toBe('ExaltedOrbExpected-51%purchasingpower-40%');
    expect(rows[2]).toBe('ChaosOrbExpected+5%purchasingpower+69%');
    expect(rows[3]).toBe('bestAncientCollarboneworstleague+325%Expected+160%purchasingpower+412%');
    expect(card.querySelector('a[href="/hold"]')).not.toBeNull();
  });

  it('hides the best row when the best place is Divines, and the card when /api/store fails', async () => {
    const divine = storeRow(9, 'Divine Orb', { anchor: true, best: true });
    store.mockResolvedValue(storeDto({ best: divine, verdict: 'Keep Divines.' }));
    let el = await render(dto());
    expect(el.querySelector('section.keep')?.textContent).toContain('Keep Divines.');
    expect(el.querySelector('.keep-row.best')).toBeNull();

    store.mockRejectedValue(new Error('boom'));
    el = await render(dto());
    expect(el.querySelector('section.keep')).toBeNull();
    expect(el.textContent).toContain('Nothing to do right now — hold.');
  });

  it('burn mode shows a warning banner', async () => {
    const d = dto();
    const el = await render(dto({ context: { ...d.context, profile: { ...d.context.profile, objective: 'burn' } } }));
    expect(el.textContent).toContain('Burn mode: no trading suggestions.');
  });
});
