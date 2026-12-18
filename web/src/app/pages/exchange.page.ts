import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { ExchangeRateDto, ExchangeRowDto } from '../api/types';
import { ClockService } from '../core/clock.service';
import { fmtAsOf, fmtPrice, isNum, signClass } from '../core/format';
import { dict } from '../core/i18n';
import { LeagueService } from '../core/league.service';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { Accessor, SortState } from '../core/sort';
import { U, UNIT, type UnitCode, roles, shortOf } from '../core/unit';
import { ViewService } from '../core/view.service';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { SparklineComponent } from '../shared/sparkline.component';

const T = dict({
  en: {
    title: 'Currency Exchange',
    sub: 'every currency in Divine, Exalted and Chaos at once',
    empty: 'No exchange prices for this league yet.',
    rateOf: (from: string, to: string) => `1 ${from} =`,
    d24: '24h', d7: '7d',
    rising: 'rising', falling: 'falling',
    search: 'Search', searchPh: 'name or category',
    category: 'Category', all: 'all',
    popular: 'popular only',
    popularNote: 'Hides items traded below the liquidity line of your rules (context bar): what you cannot buy or sell in bulk quickly.',
    anchors: 'show Divine, Exalted, Chaos',
    shown: (n: number, of: number) => n === of ? `${n} items` : `${n} of ${of} items`,
    col: { name: 'Name', category: 'Category', ratio: 'In game', ratioTip: 'What the Currency Exchange should show for buying it with Exalted: how many you get for 1 Ex, or how many Ex one costs.', d7: '7d ({U})', traded: 'Traded 24h ({U})', pair: 'Mostly against', spark: '7 days ({U})' },
    priceTip: (u: string) => `Price in ${u}, and its change over 24 hours measured in ${u}`,
    perEx: (n: string) => `${n} per Ex`,
    eachEx: (n: string) => `${n} Ex each`,
    pairTip: 'The currency it traded against most in the last 24 hours, and that pair\'s share: ask in it to fill fastest.',
    how: 'How to read it',
    how1: 'Each price column says what one item costs in that currency, and how that price moved over 24 hours measured in the same currency. An item can rise against one and fall against another: when Chaos itself jumps, everything looks cheaper in Chaos.',
    how2: '"In game" is the ratio to expect on the Currency Exchange when you pay in Exalted. Prices are hourly and at least an hour old: check the Market Ratio in game before you confirm.',
    noMatch: 'no items match the filters',
    foot: 'Hourly prices from the official Currency Exchange history, at least an hour old. Hover a price to see it in all three currencies.',
  },
  ru: {
    title: 'Биржа валют',
    sub: 'каждая валюта сразу в Divine, Exalted и Chaos',
    empty: 'Для этой лиги ещё нет цен биржи.',
    rateOf: (from: string, to: string) => `1 ${from} =`,
    d24: '24ч', d7: '7д',
    rising: 'растёт', falling: 'падает',
    search: 'Поиск', searchPh: 'название или категория',
    category: 'Категория', all: 'все',
    popular: 'только ходовые',
    popularNote: 'Скрывает предметы, которыми торгуют меньше линии ликвидности из ваших правил (панель контекста): их не купить и не продать быстро оптом.',
    anchors: 'показывать Divine, Exalted, Chaos',
    shown: (n: number, of: number) => n === of ? `${n} предм.` : `${n} из ${of} предм.`,
    col: { name: 'Название', category: 'Категория', ratio: 'В игре', ratioTip: 'Что должна показать биржа валют при покупке за Exalted: сколько штук дают за 1 Ex или сколько Ex стоит одна.', d7: '7д ({U})', traded: 'Оборот 24ч ({U})', pair: 'В основном за', spark: '7 дней ({U})' },
    priceTip: (u: string) => `Цена в ${u} и её изменение за 24 часа, измеренное в ${u}`,
    perEx: (n: string) => `${n} за Ex`,
    eachEx: (n: string) => `${n} Ex за штуку`,
    pairTip: 'Валюта, за которую его больше всего меняли за последние 24 часа, и доля этой пары: просите её, чтобы сделка прошла быстрее.',
    how: 'Как читать',
    how1: 'Каждый столбец цены — сколько стоит одна штука в этой валюте и как эта цена изменилась за 24 часа, измеренная в той же валюте. Предмет может расти к одной валюте и падать к другой: когда дорожает сам Chaos, в Chaos всё выглядит дешевле.',
    how2: '«В игре» — соотношение, которое стоит ожидать на бирже валют при оплате в Exalted. Цены почасовые и отстают минимум на час: перед подтверждением сверьтесь с Market Ratio в игре.',
    noMatch: 'ни один предмет не подходит под фильтры',
    foot: 'Почасовые цены из истории официальной биржи валют, с задержкой не меньше часа. Наведите на цену, чтобы увидеть её во всех трёх валютах.',
  },
});

type Col = 'name' | 'category' | 'p0' | 'p1' | 'p2' | 'd7' | 'traded' | 'pair';
/** The three price columns, the site's unit first. */
const ORDER = roles();
const PRICE: Record<UnitCode, (r: ExchangeRowDto) => number> = { div: (r) => r.priceInDiv, ex: (r) => r.priceInEx, chaos: (r) => r.priceInChaos };
const CHG24: Record<UnitCode, (r: ExchangeRowDto) => number | null | undefined> = { div: (r) => r.chg24hInDiv, ex: (r) => r.chg24hInEx, chaos: (r) => r.chg24hInChaos };
const CHG7: Record<UnitCode, (r: ExchangeRowDto) => number | null | undefined> = { div: (r) => r.chg7dInDiv, ex: (r) => r.chg7dInEx, chaos: (r) => r.chg7dInChaos };
/** Every price column sorts the same way: by price, which is the same order in any currency. */
const ACCESSORS: Record<Col, Accessor<ExchangeRowDto>> = {
  name: (r) => r.name, category: (r) => r.category,
  p0: (r) => r.priceInEx, p1: (r) => r.priceInEx, p2: (r) => r.priceInEx,
  d7: (r) => CHG7[UNIT](r), traded: (r) => r.traded24h, pair: (r) => r.mainQuote,
};

/** "4.3 per Ex" for what costs under one Exalted, "1.7 Ex each" above: the ratio the in-game exchange shows. */
export function ratioText(priceInEx: number): string {
  if (!isNum(priceInEx) || priceInEx <= 0) return '—';
  return priceInEx < 1 ? T.perEx(fmtPrice(1 / priceInEx)) : T.eachEx(fmtPrice(priceInEx));
}

@Component({
  selector: 'app-exchange-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FORMAT_PIPES, RouterLink, LoadStateComponent, PageHelpComponent, TermDirective, PoedbLinkComponent, PriceTipDirective, SparklineComponent],
  styles: `
    .rates { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .rate { border: 1px solid var(--border); border-radius: 6px; padding: 8px 14px; background: var(--panel); min-width: 190px; }
    .rate .k { font-size: .75rem; color: var(--muted); }
    .rate .v { font: 600 1.25rem var(--mono); }
    .rate .d { font: .75rem var(--mono); display: flex; gap: 10px; }
    .how { margin: 0 0 12px; font-size: .8rem; color: var(--muted); max-width: 900px; }
    .how summary { cursor: pointer; color: var(--text); }
    .icon { width: 22px; height: 22px; object-fit: contain; vertical-align: middle; margin-right: 6px; }
    td.p { white-space: nowrap; }
    td.p .chg { font-size: .72rem; margin-left: 6px; }
    tr.anchor td { background: color-mix(in srgb, var(--accent) 6%, transparent); }
    th.u0, td.u0 { font-weight: 600; }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}</span>
      @if (dto(); as d) { <span class="data-age">{{ asOfText() }}</span> }
    </div>
    <app-page-help key="exchange" />

    <app-load-state [res]="exchange" [empty]="all().length === 0" [emptyText]="t.empty"><ng-template>
      <div class="rates" data-help="exchange.rates">
        @for (r of rates(); track r.from + r.to) {
          <div class="rate" [appPrice]="r.value" [priceIn]="unitOf(r.to)">
            <div class="k">{{ t.rateOf(r.from, r.to) }}</div>
            <div class="v">{{ r.value | price }} <span class="muted">{{ short(unitOf(r.to)) }}</span></div>
            <div class="d">
              <span [class]="sign(r.chg24h)">{{ t.d24 }} {{ r.chg24h | pct: 1 }}</span>
              <span [class]="sign(r.chg7d)">{{ t.d7 }} {{ r.chg7d | pct: 1 }}</span>
            </div>
          </div>
        }
      </div>
      <details class="how">
        <summary>{{ t.how }}</summary>
        <p>{{ t.how1 }}</p>
        <p>{{ t.how2 }}</p>
      </details>

      <div class="controls" data-help="exchange.filters">
        <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
        <label>{{ t.category }}
          <select (change)="category.set(val($event))">
            <option value="" [selected]="category() === ''">{{ t.all }}</option>
            @for (c of categories(); track c) { <option [value]="c" [selected]="category() === c">{{ c }}</option> }
          </select>
        </label>
        <label appTerm="popularOnly" [termNote]="t.popularNote"><input type="checkbox" [checked]="popular()" (change)="popular.set(checked($event))" /> {{ t.popular }}</label>
        <label><input type="checkbox" [checked]="anchors()" (change)="anchors.set(checked($event))" /> {{ t.anchors }}</label>
        <span class="badge info">{{ t.shown(rows().length, all().length) }}</span>
      </div>

      <div class="table-wrap" data-help="exchange.table">
        <table class="grid">
          <thead>
            <tr>
              <th class="sortable" (click)="sort.toggle('name', 'asc')">{{ t.col.name }} {{ sort.indicator('name') }}</th>
              <th class="sortable" (click)="sort.toggle('category', 'asc')">{{ t.col.category }} {{ sort.indicator('category') }}</th>
              @for (u of order; track u; let i = $index) {
                <th class="sortable num" [class.u0]="i === 0" [appTerm]="u" [title]="t.priceTip(short(u))" (click)="sort.toggle(priceCol(i), 'asc')">
                  {{ short(u) }} · {{ t.d24 }} {{ sort.indicator(priceCol(i)) }}</th>
              }
              <th class="sortable num" appTerm="chg" (click)="sort.toggle('d7')">{{ t.col.d7 }} {{ sort.indicator('d7') }}</th>
              <th class="num" [title]="t.col.ratioTip">{{ t.col.ratio }}</th>
              <th class="sortable num" appTerm="vol24h" (click)="sort.toggle('traded')">{{ t.col.traded }} {{ sort.indicator('traded') }}</th>
              <th class="sortable" [title]="t.pairTip" (click)="sort.toggle('pair', 'asc')">{{ t.col.pair }} {{ sort.indicator('pair') }}</th>
              <th appTerm="spark">{{ t.col.spark }}</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.itemId) {
              <tr [class.anchor]="r.anchor">
                <td class="name"><a [routerLink]="['/item', r.itemId]">@if (r.icon) { <img class="icon" [src]="r.icon" alt="" loading="lazy" /> }{{ r.name }}</a>
                  <app-poedb-link [name]="r.name" /></td>
                <td class="muted">{{ r.category }}</td>
                @for (u of order; track u; let i = $index) {
                  <td class="num p" [class.u0]="i === 0" [appPrice]="price(u, r)" [priceIn]="u">{{ price(u, r) | price }}<span class="chg" [class]="sign(chg24(u, r))">{{ chg24(u, r) | pct: 0 }}</span></td>
                }
                <td class="num" [class]="sign(chg7(r))">{{ chg7(r) | pct: 0 }}</td>
                <td class="num mono">{{ ratio(r) }}</td>
                <td class="num" [appPrice]="r.traded24h">{{ r.traded24h | compact }}</td>
                <td class="muted">@if (r.mainQuote) { {{ r.mainQuote }} <span class="mono">{{ r.mainQuoteShare | share }}</span> } @else { — }</td>
                <td><app-spark [values]="r.spark" /></td>
              </tr>
            } @empty {
              <tr><td colspan="10" class="muted">{{ t.noMatch }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <p class="muted foot">{{ t.foot }}</p>
    </ng-template></app-load-state>
  `,
})
export class ExchangePage {
  private readonly api = inject(ApiService);
  private readonly leagues = inject(LeagueService);
  private readonly view = inject(ViewService);
  private readonly clock = inject(ClockService);
  protected readonly t = T;
  protected readonly u = U;
  protected readonly order = ORDER;
  protected readonly sign = signClass;

  protected readonly exchange = resource({
    params: () => this.leagues.leagueId() ?? undefined,
    loader: ({ params, abortSignal }) => this.api.exchange(params, abortSignal),
  });
  protected readonly dto = computed(() => (this.exchange.hasValue() ? this.exchange.value() : null));
  protected readonly all = computed(() => this.dto()?.rows ?? []);
  protected readonly rates = computed<readonly ExchangeRateDto[]>(() => this.dto()?.rates ?? []);
  protected readonly asOfText = computed(() => fmtAsOf(this.dto()?.asOf, this.clock.now()));
  protected readonly categories = computed(() => [...new Set(this.all().map((r) => r.category))].sort());

  protected readonly q = signal('');
  protected readonly category = signal('Currency');
  protected readonly popular = signal(true);
  protected readonly anchors = signal(true);
  protected readonly sort = new SortState<Col>('p0', 'asc');

  private readonly filtered = computed(() => {
    const terms = searchTerms(this.q());
    const cat = this.category();
    const minVol = this.view.minVol();
    return this.all().filter((r) =>
      (r.anchor ? this.anchors() : (!cat || r.category === cat) && (!this.popular() || r.traded24h >= minVol))
      && matchesAll(terms, r.name, r.category));
  });
  protected readonly rows = this.sort.apply(this.filtered, ACCESSORS);

  protected priceCol(i: number): Col { return (['p0', 'p1', 'p2'] as const)[i]; }
  protected price(u: UnitCode, r: ExchangeRowDto): number { return PRICE[u](r); }
  protected chg24(u: UnitCode, r: ExchangeRowDto): number | null | undefined { return CHG24[u](r); }
  protected chg7(r: ExchangeRowDto): number | null | undefined { return CHG7[UNIT](r); }
  protected ratio(r: ExchangeRowDto): string { return ratioText(r.priceInEx); }
  protected short(u: UnitCode): string { return shortOf(u); }
  protected unitOf(name: string): UnitCode { return name.startsWith('Exalted') ? 'ex' : name.startsWith('Chaos') ? 'chaos' : 'div'; }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected checked(e: Event): boolean { return (e.target as HTMLInputElement).checked; }
}
