import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import { ViewService } from '../core/view.service';
import type { CandleDto, ContextDto, DecideRowDto, Interval, LeagueCurvesDto, LeaguePhaseValueDto, Numeraire, PhaseLevelDto, StatPointDto } from '../api/types';
import { LeagueService } from '../core/league.service';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { COLORS, ChartComponent, ChartSpec, LinePt, SeriesSpec, tint } from '../shared/chart.component';
import { DataAgeComponent } from '../shared/data-age.component';
import { LeagueOverlayChartComponent, OverlayLine, OverlayMark } from '../shared/league-overlay-chart.component';
import { ItemTrackComponent } from '../shared/item-track.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { VERDICTS } from './decide.page';
import { dict, plural } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { O, OTHER, U, parseUnit } from '../core/unit';

const T = dict({
  en: {
    today: (d: number) => `today · day ${d}`,
    stop: 'stop',
    horizon: 'horizon',
    empty: 'This item has no data in the selected league.',
    descriptive: 'descriptive — not a recommendation',
    verdict: 'Verdict',
    expected: 'Expected',
    confidence: (c: string) => `${c} confidence`,
    worst: 'worst league',
    purchasingPower: 'purchasing power',
    medianRange: 'median in {U} (worst..best)',
    leagues: 'leagues',
    sellAround: 'sell around',
    youHold: 'you hold',
    oneVerdict: 'One verdict per item over the context bar\'s span',
    oneVerdictTail: ' and rules: the same Expected Decide, Today and Market show. ',
    compare: 'Compare in Decide →',
    priceDiv: 'Price ({U})',
    priceEx: 'Price ({O})',
    vol24Div: 'Vol 24h ({U})',
    volItemsNote: 'Counted in units of the item, not {Us}.',
    vol24Items: 'Vol 24h (items)',
    hoursTraded: 'Hours traded',
    stockNote: 'The small number is the 24h change in listed stock.',
    stock: 'Stock',
    rsiNote: 'Second number: RSI(14), 0–100. Above 70 the rise was steep (overbought), below 30 the fall was steep (oversold).',
    priceConf: 'Price confidence',
    firstSeen: 'First seen',
    note: 'Note',
    pricedInEx: 'priced in {O} (1 {U} = 1 {U})',
    across: 'This item across leagues',
    indexTip: 'Price divided by that league\'s own start price',
    index: 'index vs start (×)',
    priceInDiv: 'price in {U}',
    thisLeagueDay: 'this league: day',
    priorTip: 'A handful of past leagues: a prior with wide uncertainty, not a forecast',
    priorTag: 'past leagues are priors, not forecasts',
    patch: 'Patch',
    unversioned: '(unversioned)',
    source: ' — source:',
    mayNotApply: ' Past leagues may not apply.',
    noLeagueHistory: 'No league history for this item yet.',
    howIndex: 'How to read: x = days since each league\'s launch. Faint lines: past leagues; shaded band: their range (lowest to highest); gold line: their median; bold red: this league. Each league is divided by its own start price, so ×2 = double its start price.',
    howDiv: 'Price in {U} by league day. Leagues start at different price levels, so the band and median are only shown in index mode.',
    clickName: 'Click a name above to hide or show it.',
    quoteNote: 'Show the price in Divines, Exalted or Chaos.',
    inNum: (n: string) => `in ${n}`,
    ma24: 'MA 24h',
    ma7: 'MA 7d',
    maOnly: (n: string) => `moving averages and RSI are only available in ${n}`,
    oneHour: '1h: one VWAP per hour, drawn as a line',
    noCandles: 'No candles for this item yet.',
    panes: (num: string, stock: boolean) => `Panes: price (${num}) · volume (Ex) · ${stock ? 'listed stock · ' : ''}RSI(14)${stock ? '' : ' · no listed-stock data for this item'}`,
    quotesHead: 'Price in every quote it trades against',
    noQuotes: 'No quotes.',
    quote: 'Quote',
    executed: 'Executed lo–hi',
    hour: 'Hour',
    vwapNote: (name: string) => `VWAP = units of the quote currency per one ${name}.`,
    lifecycle: 'Past leagues lifecycle',
    lifecycleSub: (u: string) => `price per league-age phase, in ${u}`,
    noLifecycle: 'No past-league history for this item yet (needs finished leagues in the backfill).',
    league: 'League',
    cellTip: (suspect: string | null, vol: string, hours: number) =>
      (suspect ? 'suspect data, left out of the lifecycle prior: ' + suspect + '\n' : '') + 'vol ' + vol + ' {U}, ' + hours + ' h traded',
    medianOfLeagues: 'median of leagues',
    levelTip: (med: string, lo: string, hi: string, n: number) => `index ${med} (${lo}–${hi}), n=${n}`,
    peak: 'peak phase',
    trough: 'trough phase',
    peakNote: '▲ peak / ▼ trough phase of the median path.',
    hatched: ' hatched = suspect value (hover for why). ',
    basedOn: (n: number) => `Based on ${n} past league(s): a prior, not a forecast.`,
    phase: (p: number) => `phase ${p}`,
    price: (n: string) => `price (${n})`,
    volumeEx: 'volume (Ex)',
    listedStock: 'listed stock',
    interval: (i: string) => i,
    conf: (c: string) => c,
  },
  ru: {
    today: (d) => `сегодня · день ${d}`,
    stop: 'остановка',
    horizon: 'горизонт',
    empty: 'У этого предмета нет данных в выбранной лиге.',
    descriptive: 'описание — не рекомендация',
    verdict: 'Вердикт',
    expected: 'Ожидаемое',
    confidence: (c) => `уверенность: ${c}`,
    worst: 'худшая лига',
    purchasingPower: 'покупательная способность',
    medianRange: 'медиана в {U} (худшая..лучшая)',
    leagues: 'лиги',
    sellAround: 'продавать около',
    youHold: 'у вас',
    oneVerdict: 'Один вердикт на предмет по периоду',
    oneVerdictTail: ' и правилам из панели контекста: то же Ожидаемое, что на страницах «Решить», «Сегодня» и «Рынок». ',
    compare: 'Сравнить в «Решить» →',
    priceDiv: 'Цена ({U})',
    priceEx: 'Цена ({O})',
    vol24Div: 'Объём 24ч ({U})',
    volItemsNote: 'В штуках этого предмета, а не в {U1}.',
    vol24Items: 'Объём 24ч (шт.)',
    hoursTraded: 'Часы сделок',
    stockNote: 'Маленькое число — изменение выставленного запаса за 24ч.',
    stock: 'Запас',
    rsiNote: 'Второе число: RSI(14), 0–100. Выше 70 — рост был резким (перекупленность), ниже 30 — падение было резким (перепроданность).',
    priceConf: 'Надёжность цены',
    firstSeen: 'Впервые замечен',
    note: 'Примечание',
    pricedInEx: 'цена в {O} (1 {U} = 1 {U})',
    across: 'Этот предмет в разных лигах',
    indexTip: 'Цена, делённая на стартовую цену той же лиги',
    index: 'индекс к старту (×)',
    priceInDiv: 'цена в {U}',
    thisLeagueDay: 'эта лига: день',
    priorTip: 'Всего несколько прошлых лиг: приор с большой неопределённостью, а не прогноз',
    priorTag: 'прошлые лиги — приоры, а не прогнозы',
    patch: 'Патч',
    unversioned: '(без версии)',
    source: ' — источник:',
    mayNotApply: ' Прошлые лиги могут быть неприменимы.',
    noLeagueHistory: 'Истории по лигам для этого предмета пока нет.',
    howIndex: 'Как читать: x = дни от старта каждой лиги. Бледные линии: прошлые лиги; закрашенная полоса: их диапазон (от минимума до максимума); золотая линия: их медиана; жирная красная: эта лига. Каждая лига поделена на свою стартовую цену, так что ×2 = вдвое выше её стартовой цены.',
    howDiv: 'Цена в {U} по дням лиги. Лиги стартуют с разных уровней цен, поэтому полоса и медиана показаны только в режиме индекса.',
    clickName: 'Щёлкните по названию выше, чтобы скрыть или показать линию.',
    quoteNote: 'Показать цену в Divine, Exalted или Chaos.',
    inNum: (n) => `в ${n}`,
    ma24: 'MA 24ч',
    ma7: 'MA 7д',
    maOnly: (n) => `скользящие средние и RSI доступны только в ${n}`,
    oneHour: '1ч: один VWAP в час, рисуется линией',
    noCandles: 'Свечей для этого предмета пока нет.',
    panes: (num, stock) => `Панели: цена (${num}) · объём (Ex) · ${stock ? 'выставленный запас · ' : ''}RSI(14)${stock ? '' : ' · для этого предмета нет данных о выставленном запасе'}`,
    quotesHead: 'Цена во всех валютах, на которые он торгуется',
    noQuotes: 'Котировок нет.',
    quote: 'Котировка',
    executed: 'Исполнено мин.–макс.',
    hour: 'Час',
    vwapNote: (name) => `VWAP = единиц валюты котировки за один ${name}.`,
    lifecycle: 'Цикл в прошлых лигах',
    lifecycleSub: (u) => `цена по фазам лиги, в ${u}`,
    noLifecycle: 'Истории прошлых лиг для этого предмета пока нет (нужны завершённые лиги в загруженной истории).',
    league: 'Лига',
    cellTip: (suspect, vol, hours) =>
      (suspect ? 'подозрительные данные, исключены из приора по циклу лиги: ' + suspect + '\n' : '') + 'объём ' + vol + ' {U}, часов со сделками: ' + hours,
    medianOfLeagues: 'медиана лиг',
    levelTip: (med, lo, hi, n) => `индекс ${med} (${lo}–${hi}), n=${n}`,
    peak: 'фаза пика',
    trough: 'фаза дна',
    peakNote: '▲ пик / ▼ дно медианного пути.',
    hatched: ' штриховка = подозрительное значение (наведите, чтобы узнать причину). ',
    basedOn: (n) => `По ${n} ${plural(n, 'прошлой лиге', 'прошлым лигам', 'прошлым лигам')}: это приор, а не прогноз.`,
    phase: (p) => `фаза ${p}`,
    price: (n) => `цена (${n})`,
    volumeEx: 'объём (Ex)',
    listedStock: 'выставленный запас',
    interval: (i) => i.replace(/h$/, 'ч').replace(/d$/, 'д'),
    conf: (c) => ({ high: 'высокая', medium: 'средняя', low: 'низкая' } as Record<string, string>)[c] ?? c,
  },
});

export type CurveMode = 'index' | 'div';

/** One overlay line per league: the index vs its own start level, or the price in Div. */
export function curveLines(dto: LeagueCurvesDto | null, mode: CurveMode): OverlayLine[] {
  return (dto?.leagues ?? []).map((l) => ({
    name: l.league, current: l.current,
    points: l.points.map((p) => ({ day: p.day, value: mode === 'index' ? p.index : p.priceDiv })),
  }));
}

/** "today" plus the owner's milestones, stop day and horizon (from /api/context), one mark per day. */
export function curveMarks(today: number | null | undefined, ctx: ContextDto | null): OverlayMark[] {
  const out: OverlayMark[] = [];
  if (typeof today === 'number' && Number.isFinite(today)) out.push({ day: Math.floor(today), label: T.today(Math.floor(today)), today: true });
  if (ctx) {
    const extra: OverlayMark[] = (ctx.profile.milestones ?? []).map((m) => ({ day: m.day, label: m.label }));
    if (ctx.profile.stopDay !== null && ctx.profile.stopDay !== undefined) extra.push({ day: ctx.profile.stopDay, label: T.stop });
    if (ctx.horizonDay !== null) extra.push({ day: ctx.horizonDay, label: T.horizon });
    for (const m of extra) if (Number.isFinite(m.day) && !out.some((o) => !o.today && o.day === m.day)) out.push(m);
  }
  return out;
}

const INTERVAL_SEC: Record<Interval, number> = { '1h': 3600, '4h': 4 * 3600, '1d': 86400 };

@Component({
  selector: 'app-item-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, ChartComponent, DataAgeComponent, ItemTrackComponent, LeagueOverlayChartComponent, LoadStateComponent, PageHelpComponent, PoedbLinkComponent, RouterLink, TermDirective, ...FORMAT_PIPES],
  styles: `
    td.suspect { background: repeating-linear-gradient(135deg, transparent 0 4px, var(--hatch) 4px 8px); color: var(--muted); cursor: help; }
    span.suspect { background: repeating-linear-gradient(135deg, transparent 0 4px, var(--hatch) 4px 8px); }
    .warn-mark { color: var(--warn); margin-left: 2px; font-size: .625rem; vertical-align: super; }
    .across .how { margin: 6px 0 0; }
    .verdict .top { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: baseline; margin-bottom: 6px; }
    .verdict .top h2 { margin: 0; }
    .verdict .big { font-size: 1.125rem; }
    .verdict p { margin: 0 0 6px; }
    .v { font: .75rem var(--mono); padding: 1px 8px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.vendor, .v.neutral { color: var(--muted); }
  `,
  template: `
    <app-load-state [res]="detail" [empty]="!d()" [emptyText]="t.empty"><ng-template>
      @let r = d()!.row;
      <div class="panel-head">
        @if (d()!.imageUrl) { <app-poedb-link [name]="r.name"><img [src]="d()!.imageUrl" alt="" width="32" height="32" /></app-poedb-link> }
        <h1>{{ r.name }}<app-poedb-link [name]="r.name" /></h1>
        <span class="muted">{{ r.category }} · {{ leagues.league()?.name }}</span>
        <app-data-age label="stats" [hour]="r.hour" />
        <span class="label-tag">{{ t.descriptive }}</span>
      </div>
      <app-page-help key="item" />
      @if (verdict(); as v) {
        <section class="panel verdict" data-help="item.verdict">
          <div class="top">
            <h2 appTerm="verdict">{{ t.verdict }}</h2>
            <span [class]="'v ' + verdictCls(v.decision)">{{ v.label }}</span>
            @if (v.expected !== null && v.expected !== undefined) {
              <span><span class="muted" appTerm="expected">{{ t.expected }}</span> <strong class="mono big" [class]="sign(v.expected)">{{ v.expected | pct: 0 }}</strong>
                @if (v.confidence) { <span class="muted"> · <span appTerm="confidence">{{ t.confidence(t.conf(v.confidence)) }}</span></span> }</span>
            }
            @if (v.worstNet !== null && v.worstNet !== undefined) {
              <span><span class="muted" appTerm="worstNet">{{ t.worst }}</span> <span class="mono" [class]="sign(v.worstNet)">{{ v.worstNet | pct: 0 }}</span></span>
            }
            @if (v.vsBasket !== null && v.vsBasket !== undefined) {
              <span><span class="muted" appTerm="purchasingPower">{{ t.purchasingPower }}</span> <span class="mono" [class]="sign(v.vsBasket)">{{ v.vsBasket | pct: 0 }}</span></span>
            }
            @if (v.moveDiv !== null && v.moveDiv !== undefined) {
              <span><span class="muted" appTerm="range">{{ t.medianRange }}</span> <span class="mono" [class]="sign(v.moveDiv)">{{ v.moveDiv | pct: 0 }}</span>
                @if (v.n) { <span class="muted mono"> {{ v.loDiv | pct: 0 }}..{{ v.hiDiv | pct: 0 }}</span> }</span>
            }
            @if (v.n) { <span><span class="muted" appTerm="leagues">{{ t.leagues }}</span> <span class="mono">{{ v.n }}</span></span> }
            @if (v.sellAt) { <span><span class="muted" appTerm="sellAround">{{ t.sellAround }}</span> {{ v.sellAt }}</span> }
            @if (v.held) { <span><span class="muted" appTerm="youHold">{{ t.youHold }}</span> <span class="mono">{{ v.held | compact }} ({{ v.heldValueDiv | price }} {{ u }})</span></span> }
          </div>
          <p>{{ v.reason }}</p>
          <span class="muted">{{ t.oneVerdict }}{{ viewCtx.ctx()?.spanLabel ? ' (' + viewCtx.ctx()!.spanLabel + ')' : '' }}{{ t.oneVerdictTail }}</span>
          <a routerLink="/decide" [queryParams]="{ q: v.name }">{{ t.compare }}</a>
        </section>
      }
      <div class="panel kv" data-help="item.stats">
        <div><span class="k" appTerm="div">{{ t.priceDiv }}</span><span class="v" [appPrice]="r.priceDiv">{{ r.priceDiv | price }}</span></div>
        <div><span class="k" [appTerm]="otherTerm">{{ t.priceEx }}</span><span class="v" [appPrice]="r.priceEx" priceIn="other">{{ r.priceEx | price }}</span></div>
        <div><span class="k" appTerm="chg">1h</span><span class="v" [class]="sign(r.chg1h)">{{ r.chg1h | pct }}</span></div>
        <div><span class="k" appTerm="chg">24h</span><span class="v" [class]="sign(r.chg24h)">{{ r.chg24h | pct }}</span></div>
        <div><span class="k" appTerm="chg">7d</span><span class="v" [class]="sign(r.chg7d)">{{ r.chg7d | pct }}</span></div>
        <div><span class="k" appTerm="vol24h">{{ t.vol24Div }}</span><span class="v">{{ r.vol24hDiv | compact }}</span></div>
        <div><span class="k" appTerm="vol24h" [termNote]="t.volItemsNote">{{ t.vol24Items }}</span><span class="v">{{ r.vol24hItem | compact }}</span></div>
        <div><span class="k" appTerm="hoursTraded">{{ t.hoursTraded }}</span><span class="v">{{ r.hoursTraded24h }}/24</span></div>
        <div><span class="k" appTerm="stock" [termNote]="t.stockNote">{{ t.stock }}</span><span class="v">{{ r.stock | compact }} <small [class]="sign(r.stockChg24h)">{{ r.stockChg24h | pct }}</small></span></div>
        <div><span class="k" appTerm="zScore" [termNote]="t.rsiNote">z / RSI</span><span class="v">{{ r.zValue | fixed: 2 }} / {{ r.rsi14 | fixed: 0 }}</span></div>
        <div><span class="k" appTerm="priceConf">{{ t.priceConf }}</span><span class="v">{{ r.confidence | fixed: 2 }}</span></div>
        <div><span class="k">{{ t.firstSeen }}</span><span class="v">{{ d()!.firstSeen | tbDate }}</span></div>
        @if (r.pricedInEx) { <div><span class="k" appTerm="pricedInEx">{{ t.note }}</span><span class="v muted">{{ t.pricedInEx }}</span></div> }
      </div>
    </ng-template></app-load-state>
    @if (detail.hasValue() && !d()) { <app-page-help key="item" /> }

    <section class="panel across" data-help="item.across">
      <div class="panel-head">
        <h2>{{ t.across }}</h2>
        <div class="seg">
          <button [class.on]="curveMode() === 'index'" (click)="curveMode.set('index')" [title]="t.indexTip" appTerm="index">{{ t.index }}</button>
          <button [class.on]="curveMode() === 'div'" (click)="curveMode.set('div')">{{ t.priceInDiv }}</button>
        </div>
        @if (curvesDto()?.today !== null && curvesDto()?.today !== undefined) {
          <span class="muted mono">{{ t.thisLeagueDay }} {{ curvesDto()!.today! | fixed: 1 }}</span>
        }
        <span class="label-tag" [title]="t.priorTip" appTerm="prior">{{ t.priorTag }}</span>
      </div>
      @for (c of itemCaveats(); track c.id) {
        <div class="caveat-banner" role="note">
          <strong>{{ t.patch }} {{ c.patch ?? t.unversioned }}:</strong> {{ c.note }}
          @if (c.source || c.url) {
            <span class="muted">{{ t.source }}
              @if (c.url) { <a [href]="c.url" target="_blank" rel="noopener">{{ c.source ?? c.url }}</a> } @else { {{ c.source }} }</span>
          }
          @if (!c.historyApplies) { <strong>{{ t.mayNotApply }}</strong> }
        </div>
      }
      <app-load-state [res]="curves" [empty]="!curveLineList().length" [emptyText]="t.noLeagueHistory"><ng-template>
        <app-league-overlay-chart [lines]="curveLineList()" [band]="curveMode() === 'index' ? (curvesDto()?.band ?? []) : []"
          [marks]="curveMarkList()" [format]="curveMode() === 'index' ? 'mult' : 'price'" [height]="380" />
        <p class="muted how">
          @if (curveMode() === 'index') {
            {{ t.howIndex }}
          } @else {
            {{ t.howDiv }}
          }
          {{ t.clickName }}
        </p>
      </ng-template></app-load-state>
    </section>

    <app-item-track data-help="item.track" [itemId]="trackId()" />

    <section class="panel" data-help="item.chart">
      <div class="controls">
        <div class="seg" appTerm="interval">
          @for (i of intervals; track i) { <button [class.on]="interval() === i" (click)="interval.set(i)">{{ t.interval(i) }}</button> }
        </div>
        <div class="seg" appTerm="quote" [termNote]="t.quoteNote">
          @for (n of numeraires; track n) { <button [class.on]="numeraire() === n" (click)="numSel.set(n)">{{ t.inNum(n) }}</button> }
        </div>
        <label><input type="checkbox" [checked]="ma24()" (change)="ma24.set(!ma24())" [disabled]="!maAvailable()" /> <span appTerm="ma">{{ t.ma24 }}</span></label>
        <label><input type="checkbox" [checked]="ma7()" (change)="ma7.set(!ma7())" [disabled]="!maAvailable()" /> <span appTerm="ma">{{ t.ma7 }}</span></label>
        @if (!maAvailable()) { <span class="muted">{{ t.maOnly(pricedIn()) }}</span> }
        @if (interval() === '1h') { <span class="muted">{{ t.oneHour }}</span> }
      </div>
      <app-load-state [res]="candles" [empty]="candleRows().length === 0" [emptyText]="t.noCandles"><ng-template>
        <app-chart [spec]="chartSpec()" [height]="560" />
      </ng-template></app-load-state>
      <p class="muted">{{ t.panes(numeraire(), hasStock()) }}</p>
    </section>

    <div class="cols-2">
      <section class="panel" data-help="item.quotes">
        <h2 appTerm="quote">{{ t.quotesHead }}</h2>
        <app-load-state [res]="detail" [empty]="!d()?.quotes?.length" [emptyText]="t.noQuotes"><ng-template>
          <div class="table-wrap">
            <table class="grid">
              <thead><tr><th appTerm="quote">{{ t.quote }}</th><th class="num" appTerm="vwap">VWAP</th><th class="num" appTerm="executedBand">{{ t.executed }}</th><th class="num" appTerm="vol24h">{{ t.vol24Items }}</th><th class="num" appTerm="stock">{{ t.stock }}</th><th>{{ t.hour }}</th></tr></thead>
              <tbody>
                @for (q of d()!.quotes; track q.quoteId) {
                  <tr>
                    <td>{{ q.quote }}</td>
                    <td class="num">{{ q.vwap | price }}</td>
                    <td class="num">{{ q.bandLo | price }} – {{ q.bandHi | price }}</td>
                    <td class="num">{{ q.volItem24h | compact }}</td>
                    <td class="num">{{ q.stock | compact }}</td>
                    <td class="mono muted">{{ q.hour | tbTime }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="muted">{{ t.vwapNote(d()!.row.name) }}</p>
        </ng-template></app-load-state>
      </section>

      <section class="panel" data-help="item.lifecycle">
        <h2><span appTerm="phase">{{ t.lifecycle }}</span> <span class="muted">{{ t.lifecycleSub(lcUnit()) }}</span></h2>
        <app-load-state [res]="lifecycle" [empty]="!lc()" [emptyText]="t.noLifecycle"><ng-template>
          <div class="table-wrap">
            <table class="grid">
              <thead>
                <tr><th>{{ t.league }}</th>
                  @for (p of phaseCols(); track p) { <th class="num">{{ phaseLabel(p) }}</th> }
                </tr>
              </thead>
              <tbody>
                @for (l of lc()!.perLeague; track l.leagueId) {
                  <tr>
                    <td>{{ l.league }} <span class="muted">{{ l.start | tbDate }}</span></td>
                    @for (p of phaseCols(); track p) {
                      @let v = value(l.values, p);
                      <td class="num" [class.suspect]="!!v?.suspect"
                        [title]="v ? t.cellTip(v.suspect ?? null, (v.volDiv | compact), v.hoursTraded) : ''">{{ (v ? (exUnit() ? v.priceEx : v.priceDiv) : null) | price }}@if (v?.suspect) {<span class="warn-mark">?</span>}</td>
                    }
                  </tr>
                }
                <tr class="agg">
                  <td appTerm="median">{{ t.medianOfLeagues }}</td>
                  @for (p of phaseCols(); track p) {
                    @let lv = level(lc()!.row.levels, p);
                    <td class="num" [title]="lv ? t.levelTip((lv.medianIdx | fixed: 0), (lv.loIdx | fixed: 0), (lv.hiIdx | fixed: 0), lv.n) : ''">
                      {{ (lv ? (exUnit() ? lv.medianEx : lv.medianDiv) : null) | price }}
                      @if (lc()!.row.peakPhase === p) { <span class="up" [title]="t.peak" appTerm="peak">▲</span> }
                      @if (lc()!.row.troughPhase === p) { <span class="down" [title]="t.trough" appTerm="peak">▼</span> }
                    </td>
                  }
                </tr>
              </tbody>
            </table>
          </div>
          <p class="muted">{{ t.peakNote }} <span class="suspect">&nbsp;?&nbsp;</span>{{ t.hatched }}{{ t.basedOn(lc()!.row.nLeagues) }}</p>
        </ng-template></app-load-state>
      </section>
    </div>
  `,
})
export class ItemPage {
  private readonly api = inject(ApiService);
  protected readonly leagues = inject(LeagueService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly otherTerm = OTHER;
  /** Route parameter (component input binding). */
  readonly itemId = input.required<string>();
  private readonly id = computed(() => Number(this.itemId()));
  protected readonly trackId = computed(() => (Number.isFinite(this.id()) ? this.id() : null));

  protected readonly intervals: Interval[] = ['1h', '4h', '1d'];
  protected readonly numeraires: Numeraire[] = ['div', 'ex', 'chaos'];
  protected readonly interval = signal<Interval>('4h');
  protected readonly numSel = signal<Numeraire | null>(null);
  protected readonly ma24 = signal(true);
  protected readonly ma7 = signal(true);

  private readonly key = computed(() => {
    const league = this.leagues.leagueId();
    const item = this.id();
    return league === null || !Number.isFinite(item) ? undefined : { league, item };
  });

  protected readonly detail = resource({ params: this.key, loader: ({ params: p, abortSignal }) => this.api.item(p.league, p.item, abortSignal) });
  protected readonly d = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly pricedIn = computed<Numeraire>(() => parseUnit(this.d()?.pricedIn) ?? 'div');
  protected readonly numeraire = computed<Numeraire>(() => this.numSel() ?? this.pricedIn());
  protected readonly maAvailable = computed(() => this.numeraire() === this.pricedIn());

  protected readonly candles = resource({
    params: () => { const k = this.key(); return k && this.d() ? { ...k, interval: this.interval(), num: this.numeraire() } : undefined; },
    loader: ({ params: p, abortSignal }) => this.api.candles(p.league, p.item, p.interval, p.num, abortSignal),
  });
  protected readonly stats = resource({ params: this.key, loader: ({ params: p, abortSignal }) => this.api.stats(p.league, p.item, abortSignal) });

  /** The shared view context: span, rules, milestones (public; the signed-in user's own profile when signed in). */
  protected readonly viewCtx = inject(ViewService);
  /** Past leagues of the shown league's economy (softcore or hardcore). */
  private readonly hardcore = computed(() => this.leagues.league()?.hardcore ?? false);

  protected readonly curveMode = signal<CurveMode>('index');
  protected readonly curves = resource({
    params: () => (Number.isFinite(this.id()) && this.leagues.league() ? { item: this.id(), hc: this.hardcore() } : undefined),
    loader: ({ params: p, abortSignal }) => this.api.lifecycleCurves(p.item, p.hc, abortSignal),
  });
  protected readonly curvesDto = computed(() => (this.curves.hasValue() ? this.curves.value() : null));

  private readonly caveats = resource({ loader: ({ abortSignal }) => this.api.caveats(abortSignal) });
  /** Patch caveats for this item (banner above the overlay chart). */
  protected readonly itemCaveats = computed(() => (this.caveats.hasValue() ? this.caveats.value() : []).filter((c) => c.itemId === this.id()));
  protected readonly curveLineList = computed(() => curveLines(this.curvesDto(), this.curveMode()));
  protected readonly curveMarkList = computed(() =>
    curveMarks(this.curvesDto()?.leagues.some((l) => l.current) ? this.curvesDto()?.today : null,
      this.viewCtx.ctx()));
  protected readonly lifecycle = resource({
    params: () => (Number.isFinite(this.id()) && this.leagues.league() ? { item: this.id(), hc: this.hardcore() } : undefined),
    loader: ({ params: p, abortSignal }) => this.api.lifecycleItem(p.item, p.hc, abortSignal),
  });
  protected readonly lc = computed(() => (this.lifecycle.hasValue() ? this.lifecycle.value() : null));
  protected readonly exUnit = computed(() => this.lc()?.row.pricedInEx ?? false);
  protected readonly lcUnit = computed(() => (this.exUnit() ? O : U));
  protected readonly phaseCols = computed(() => {
    const lc = this.lc();
    if (!lc) return [];
    const s = new Set<number>(lc.row.levels.map((l) => l.phase));
    lc.perLeague.forEach((l) => l.values.forEach((v) => s.add(v.phase)));
    return [...s].sort((a, b) => a - b);
  });
  protected phaseLabel(p: number): string {
    const ph = this.lc()?.phases.find((x) => x.index === p);
    return ph?.label ?? T.phase(p);
  }
  protected value(vals: readonly LeaguePhaseValueDto[], p: number) { return vals.find((v) => v.phase === p) ?? null; }
  protected level(levels: readonly PhaseLevelDto[], p: number) { return levels.find((l) => l.phase === p) ?? null; }

  /** This item's Decide verdict (the shared span and rules), once its detail has loaded. */
  private readonly decide = resource({
    params: () => (this.d() ? this.viewCtx.key() : undefined),
    loader: ({ abortSignal }) => this.api.decide(abortSignal),
  });
  protected readonly verdict = computed<DecideRowDto | null>(() =>
    (this.decide.hasValue() ? this.decide.value()?.rows ?? [] : []).find((r) => r.kind === 'currency' && r.itemId === this.id()) ?? null);
  protected readonly verdictCls = (d: string) => VERDICTS.find((v) => v.key === d)?.cls ?? 'neutral';

  protected readonly candleRows = computed<CandleDto[]>(() => (this.candles.hasValue() ? this.candles.value() : []));
  protected readonly hasStock = computed(() => this.candleRows().some((c) => c.stock > 0));

  protected readonly chartSpec = computed<ChartSpec>(() => {
    const candles = this.candleRows();
    const stats: StatPointDto[] = this.stats.hasValue() ? this.stats.value() : [];
    const iv = this.interval();
    const series: SeriesSpec[] = [];
    if (iv === '1h') {
      series.push({ kind: 'line', title: T.price(this.numeraire()), color: COLORS.div, width: 2, data: candles.map((c) => ({ time: c.t, value: c.c })) });
    } else {
      series.push({ kind: 'candles', title: T.price(this.numeraire()), data: candles.map((c) => ({ time: c.t, open: c.o, high: c.h, low: c.l, close: c.c })) });
    }
    const aligned = alignStats(stats, candles, INTERVAL_SEC[iv]);
    if (this.maAvailable()) {
      if (this.ma24()) series.push({ kind: 'line', title: T.ma24, color: COLORS.ex, width: 1, lastValue: false, data: pick(aligned, (s) => s.ma24h) });
      if (this.ma7()) series.push({ kind: 'line', title: T.ma7, color: COLORS.chaos, width: 1, lastValue: false, data: pick(aligned, (s) => s.ma7d) });
    }
    series.push({ kind: 'histogram', title: T.volumeEx, color: tint(COLORS.ex, 0.45), pane: 1, format: 'compact', legend: false,
      data: candles.map((c) => ({ time: c.t, value: c.volEx })) });
    let pane = 2;
    const stretch = [4, 1];
    if (this.hasStock()) {
      series.push({ kind: 'line', title: T.listedStock, color: COLORS.muted, width: 1, pane, format: 'compact', legend: false, data: candles.map((c) => ({ time: c.t, value: c.stock })) });
      stretch.push(1);
      pane++;
    }
    const rsi = pick(aligned, (s) => s.rsi14);
    if (this.maAvailable() && rsi.length) {
      const ends = rsi.length ? [rsi[0].time, rsi[rsi.length - 1].time] : [];
      series.push({ kind: 'line', title: 'RSI 14', color: COLORS.div, width: 1, pane, format: 'fixed', legend: false, data: rsi });
      for (const lvl of [30, 70]) {
        series.push({ kind: 'line', color: COLORS.muted, width: 1, dashed: true, pane, lastValue: false, legend: false, format: 'fixed',
          data: ends.map((t) => ({ time: t, value: lvl })) });
      }
      stretch.push(1);
    }
    return { mode: 'calendar', series, paneStretch: stretch };
  });
}

/** For each candle, the stats row at the candle's close (last hourly stat inside the candle). */
export function alignStats(stats: readonly StatPointDto[], candles: readonly CandleDto[], intervalSec: number): { t: number; s: StatPointDto }[] {
  if (intervalSec === 3600) return stats.map((s) => ({ t: s.t, s }));
  const sorted = [...stats].sort((a, b) => a.t - b.t);
  const out: { t: number; s: StatPointDto }[] = [];
  let j = 0;
  let last: StatPointDto | null = null;
  for (const c of [...candles].sort((a, b) => a.t - b.t)) {
    while (j < sorted.length && sorted[j].t < c.t + intervalSec) last = sorted[j++];
    if (last && last.t >= c.t) out.push({ t: c.t, s: last });
  }
  return out;
}

function pick(rows: { t: number; s: StatPointDto }[], f: (s: StatPointDto) => number | null | undefined): LinePt[] {
  const out: LinePt[] = [];
  for (const r of rows) {
    const v = f(r.s);
    if (typeof v === 'number' && Number.isFinite(v)) out.push({ time: r.t, value: v });
  }
  return out;
}
