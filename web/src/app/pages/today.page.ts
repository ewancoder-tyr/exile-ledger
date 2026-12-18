import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { AccuracyDto, ContextDto, DecideRowDto } from '../api/types';
import { ANCHOR_NAMES, byAnchorOrder } from '../core/anchors';
import { ViewService } from '../core/view.service';
import { RANKED_BY, confLabel, verdictCls, verdictTerm } from './decide.page';
import { ClockService } from '../core/clock.service';
import { fmtDuration, fmtTime, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { bandRange, withBand } from '../shared/accuracy';
import { AccuracyNoteComponent } from '../shared/accuracy-note.component';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { O, U, YARDSTICK } from '../core/unit';

const STALE_HOLDINGS_SEC = 3 * 86400;

const T = dict({
  en: {
    title: 'Today',
    sub: 'advice only: you place every order yourself',
    startsIn: (t: string) => `starts in ${t}`,
    leagueDay: 'league day',
    span: 'span',
    lookingAhead: 'looking ahead to',
    leagueEnd: 'the league end',
    objective: { accumulate: 'accumulate', preserve: 'preserve', burn: 'burn' } as Record<string, string>,
    settings: 'Settings',
    burnTitle: 'Burn mode: no trading suggestions.',
    burnText: 'You told Settings you are spending freely on your character. Switch the objective back to get buy, sell and convert advice.',
    wealth: 'Wealth',
    holdings: (n: number) => `${n} holding(s)`,
    updated: (t: string) => ` · updated ${t} `,
    stale: 'over 3 days old',
    updateStash: 'Update stash', enterStash: 'Enter your stash',
    doThis: 'Do this session',
    actions: (n: number) => `${n} action(s), most valuable first`,
    kind: { sell: 'sell', convert: 'convert', buy: 'buy' } as Record<string, string>,
    chart: (name: string) => `${name} chart →`,
    expectedBy: (h: string) => ` {U} expected by ${h}`,
    expected: 'Expected',
    worth: 'worth',
    burnNoActions: 'Burn mode: no actions.',
    noActionsNotes: 'No actions this session — the note(s) above say why.',
    nothing: 'Nothing to do right now — hold.',
    keepTitle: 'Where to keep your wealth',
    safestFirst: 'safest first: by the worst past league',
    whereToHold: 'Where to hold →',
    purchasingPower: 'purchasing power',
    patch: 'patch',
    best: 'best',
    worstLeague: 'worst league',
    boardTitle: 'Best per purpose',
    board1: 'the same verdicts and ',
    board2: (span: string) => ` as Decide, over ${span}; not sized to your stash`,
    margin: (r: string) => `margin: 80% of past outcomes landed ${r} of the expected price`,
    allInDecide: 'all in Decide →',
    item: 'Item', verdict: 'Verdict', conf: 'Conf.', worst: 'Worst', why: 'Why',
    youHold: (q: string) => `you hold ${q}`,
    expectedTip: (p: string) => `Expected ${p}.`,
    noneQualifies: 'nothing qualifies under the current rules',
    basis: 'Basis',
    pastLeagues: (n: number, list: string) => ` Past leagues (${n}): ${list}. `,
    smallSample: ' Small sample; past leagues are priors, not forecasts. ',
    moves1: ' Expected moves are direction and rough size, not price targets: see the ',
    trackRecord: 'track record',
    unvalidated: 'unvalidated',
    secBuy: 'Buy / invest', secSell: 'Sell now', secStore: 'Store of value', secAnchors: '{O1} and {T1} vs {U1}',
    anchorsRank: 'their verdicts over the span',
  },
  ru: {
    title: 'Сегодня',
    sub: 'только советы: каждый ордер вы размещаете сами',
    startsIn: (t) => `начнётся через ${t}`,
    leagueDay: 'день лиги',
    span: 'период',
    lookingAhead: 'горизонт',
    leagueEnd: 'конец лиги',
    objective: { accumulate: 'накопление', preserve: 'сохранение', burn: 'трата' },
    settings: 'Настройки',
    burnTitle: 'Режим трат: без торговых советов.',
    burnText: 'Вы указали в «Настройках», что свободно тратите на персонажа. Верните прежнюю цель, чтобы получать советы о покупке, продаже и обмене.',
    wealth: 'Капитал',
    holdings: (n) => `${n} ${plural(n, 'позиция', 'позиции', 'позиций')}`,
    updated: (t) => ` · обновлено ${t} `,
    stale: 'старше 3 дней',
    updateStash: 'Обновить тайник', enterStash: 'Заполнить тайник',
    doThis: 'Сделать в эту сессию',
    actions: (n) => `${n} ${plural(n, 'действие', 'действия', 'действий')}, сначала самые ценные`,
    kind: { sell: 'продать', convert: 'обменять', buy: 'купить' },
    chart: (name) => `график ${name} →`,
    expectedBy: (h) => ` {U} ожидаемой прибыли к горизонту ${h}`,
    expected: 'Ожидаемое',
    worth: 'на сумму',
    burnNoActions: 'Режим трат: без действий.',
    noActionsNotes: 'В эту сессию действий нет — причина в заметках выше.',
    nothing: 'Сейчас делать нечего — держите.',
    keepTitle: 'Где хранить капитал',
    safestFirst: 'сначала самые надёжные: по худшей прошлой лиге',
    whereToHold: 'Где хранить →',
    purchasingPower: 'покупательная способность',
    patch: 'патч',
    best: 'лучшее',
    worstLeague: 'худшая лига',
    boardTitle: 'Лучшее по назначению',
    board1: 'те же вердикты и ',
    board2: (span) => `, что и в «Решить», за ${span}; без учёта вашего тайника`,
    margin: (r) => `разброс: 80% прошлых исходов оказались в пределах ${r} от ожидаемой цены`,
    allInDecide: 'все в «Решить» →',
    item: 'Предмет', verdict: 'Вердикт', conf: 'Увер.', worst: 'Худшая', why: 'Почему',
    youHold: (q) => `у вас ${q}`,
    expectedTip: (p) => `Ожидаемое ${p}.`,
    noneQualifies: 'по текущим правилам ничего не подходит',
    basis: 'Основа',
    pastLeagues: (n, list) => ` Прошлые лиги (${n}): ${list}. `,
    smallSample: ' Выборка мала; прошлые лиги — приоры, а не прогнозы. ',
    moves1: ' Ожидаемые движения — это направление и примерный размер, а не целевые цены: см. ',
    trackRecord: 'точность прогнозов',
    unvalidated: 'не проверено',
    secBuy: 'Купить / вложить', secSell: 'Продать сейчас', secStore: 'Хранить', secAnchors: '{O1} и {T1} против {U1}',
    anchorsRank: 'их вердикты за период',
  },
});

@Component({
  selector: 'app-today-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, AccuracyNoteComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    .status { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: baseline; }
    .status .league { font-size: 1rem; font-weight: 600; }
    .burn { border-left-color: var(--down); background: var(--danger-bg); font-size: .875rem; }
    .burn strong { color: var(--down); text-transform: uppercase; letter-spacing: .03em; }
    .wealth { display: flex; flex-wrap: wrap; gap: 6px 22px; align-items: baseline; }
    .wealth .big { font: 600 1.25rem var(--mono); }
    .cards { display: flex; flex-direction: column; gap: 10px; }
    .card { border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; background: var(--panel-2); }
    .card .top { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
    .card .instr { font-size: .9375rem; font-weight: 600; color: var(--heading); }
    .card .open { font-size: .75rem; margin-left: auto; }
    .card .gain { font: 600 .8125rem var(--mono); margin: 4px 0 2px; }
    .card .skip { font-size: .75rem; }
    .card details { margin-top: 4px; font-size: .75rem; }
    .card summary { cursor: pointer; }
    .card ul { margin: 4px 0 0; padding-left: 1.3em; }
    .kind { text-transform: uppercase; }
    .kind.sell { color: var(--down); border-color: var(--down); }
    .kind.buy { color: var(--up); border-color: var(--up); }
    .kind.convert { color: var(--ex); border-color: var(--ex); }
    .hold { font-size: .9375rem; padding: 16px 12px; text-align: center; }
    .cur { display: flex; flex-wrap: wrap; gap: 10px; }
    .cur .card { flex: 1 1 280px; }
    .basis { font-size: .75rem; }
    .keep p { margin: 0 0 6px; }
    .keep-rows { display: flex; flex-wrap: wrap; gap: 6px 26px; }
    .keep-row { white-space: nowrap; }
    .keep-row .muted { margin-left: 10px; }
    .keep-row .mono, .keep-row strong { margin-left: 4px; }
    .keep-row .badge + strong { margin-left: 6px; }
    .board { display: grid; grid-template-columns: repeat(auto-fit, minmax(560px, 1fr)); gap: 12px; }
    .board section { min-width: 0; overflow-x: auto; }
    .board section { border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; background: var(--panel-2); }
    .board h3 { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; margin: 0 0 6px; font-size: .875rem; }
    .board h3 .rk { font: 400 .6875rem var(--sans); color: var(--muted); }
    .board h3 a { margin-left: auto; font: 400 .75rem var(--sans); }
    .board table { width: 100%; }
    .board td.why { color: var(--muted); font-size: .6875rem; max-width: 320px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .board td.exp { font-weight: 600; }
    .conf { font: .625rem var(--mono); padding: 0 5px; border-radius: 6px; border: 1px solid var(--border); color: var(--muted); }
    .conf.high { color: var(--up); border-color: var(--up-border); }
    .conf.medium { color: var(--accent); border-color: var(--accent-border); }
    .v { font: .6875rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.vendor, .v.neutral { color: var(--muted); }
    tr.held td { background: var(--row-selected); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}</span>
      @if (dto(); as d) { <app-accuracy-note data-help="today.accuracy" [acc]="d.accuracy" /> }
    </div>
    <app-page-help key="today" />

    <app-load-state [res]="today"><ng-template>
      @let d = today.value()!;
      @let c = d.context;

      <section class="panel" data-help="today.status">
        <div class="status">
          <span class="league">{{ c.leagueName }}</span>
          @if (isPending(c)) {
            <span class="badge info" appTerm="phaseLabel">{{ t.startsIn(countdown()) }}</span>
          } @else {
            <span class="mono" appTerm="leagueDay">{{ t.leagueDay }} {{ c.ageDays | fixed: 1 }}</span>
            <span class="badge" appTerm="phaseLabel">{{ c.phaseLabel }}</span>
          }
          <span><span appTerm="phase">{{ t.span }}</span>: <strong class="mono">{{ c.spanLabel }}</strong></span>
          <span><span appTerm="horizon">{{ t.lookingAhead }}</span>: <strong>{{ c.horizon ?? t.leagueEnd }}</strong></span>
          @if (c.exPerDiv !== null) { <span class="mono" appTerm="divEx">1 Div = {{ c.exPerDiv | price }} Ex</span> }
          <span class="badge" appTerm="objective" [class.err]="c.profile.objective === 'burn'" [class.info]="c.profile.objective !== 'burn'">{{ t.objective[c.profile.objective] ?? c.profile.objective }}</span>
          <a routerLink="/settings">{{ t.settings }}</a>
        </div>
      </section>

      @if (c.profile.objective === 'burn') {
        <div class="note burn"><strong appTerm="burn">{{ t.burnTitle }}</strong>
          {{ t.burnText }}</div>
      }

      <section class="panel" data-help="today.wealth">
        <div class="wealth">
          <span class="muted" appTerm="wealth">{{ t.wealth }}</span>
          <span class="big" [appPrice]="d.wealthDiv">{{ d.wealthDiv | price }} {{ u }}</span>
          @if (d.wealthEx !== null) { <span class="mono muted">≈ {{ d.wealthEx | compact }} {{ o }}</span> }
          <span class="muted">{{ t.holdings(d.holdingsCount) }}
            @if (d.holdingsUpdated !== null) { {{ t.updated(updated(d.holdingsUpdated)) }} }
          </span>
          @if (holdingsStale()) { <span class="badge warn">{{ t.stale }}</span> }
          <a routerLink="/stash">{{ d.holdingsCount ? t.updateStash : t.enterStash }}</a>
        </div>
      </section>

      @for (n of d.notes; track $index) { <div class="note">{{ n }}</div> }

      <section class="panel" data-help="today.actions">
        <div class="panel-head">
          <h2>{{ t.doThis }}</h2>
          @if (d.actions.length) { <span class="muted">{{ t.actions(d.actions.length) }}</span> }
        </div>
        <div class="cards">
          @for (a of d.actions; track a.itemId + a.kind) {
            <div class="card">
              <div class="top">
                <span class="badge kind" [class]="a.kind" appTerm="actionKind">{{ t.kind[a.kind] ?? a.kind }}</span>
                <span class="instr">{{ a.instruction }}<app-poedb-link [name]="a.name" /></span>
                @if (c.league) { <a class="open" [routerLink]="['/item', a.itemId]" [queryParams]="{ league: c.league.id }">{{ t.chart(a.name) }}</a> }
              </div>
              <div class="gain" [class]="sign(a.expectedGainDiv)" [title]="band(d.accuracy)" appTerm="expectedGain">
                {{ a.expectedGainDiv >= 0 ? '+' : '' }}{{ a.expectedGainDiv | price }}{{ t.expectedBy(a.horizon) }}
                <span class="muted">(<span appTerm="expected">{{ t.expected }}</span> {{ a.expectedMove | pct: 0 }} · {{ a.qty | compact }} × {{ a.name }} {{ t.worth }} {{ a.valueDiv | price }} {{ u }})</span>
              </div>
              @if (a.skipIf) { <div class="skip muted" appTerm="skipIf">{{ capFirst(a.skipIf) }}</div> }
              <details>
                <summary appTerm="factors">{{ a.why }}</summary>
                <ul>
                  @for (f of a.factors; track f.name) {
                    <li><span [class]="sign(f.contribution)" class="mono">{{ f.contribution >= 0 ? '+' : '' }}{{ f.contribution | fixed: 2 }}</span>
                      <strong> {{ f.name }}</strong>: {{ f.text }}</li>
                  }
                </ul>
              </details>
            </div>
          } @empty {
            @if (c.profile.objective === 'burn') {
              <div class="hold muted">{{ t.burnNoActions }}</div>
            } @else if (d.notes.length) {
              <div class="hold muted">{{ t.noActionsNotes }}</div>
            } @else {
              <div class="hold muted">{{ t.nothing }}</div>
            }
          }
        </div>
      </section>

      @if (storeDto(); as st) {
        <section class="panel keep" data-help="today.keep">
          <div class="panel-head">
            <h2>{{ t.keepTitle }}</h2>
            <span class="muted">{{ st.from }} → {{ st.to }} · {{ t.safestFirst }}</span>
            <a routerLink="/hold">{{ t.whereToHold }}</a>
            <app-accuracy-note [acc]="st.accuracy" focus="hold" />
          </div>
          <p>{{ st.verdict }}</p>
          <div class="keep-rows">
            @for (r of storeAnchors(); track r.itemId) {
              <span class="keep-row"><strong>{{ r.name }}</strong><app-poedb-link [name]="r.name" />
                <span class="muted" appTerm="expected">{{ t.expected }}</span> <span class="mono" [class]="sign(r.expected)">{{ r.expected | pct: 0 }}</span>
                <span class="muted" appTerm="purchasingPower">{{ t.purchasingPower }}</span> <span class="mono" [class]="sign(r.vsBasket)">{{ r.vsBasket | pct: 0 }}</span>
                @if (r.caveat) { <span class="caveat-tag" [title]="r.caveat" appTerm="caveat">{{ t.patch }}</span> }</span>
            }
            @if (st.best; as b) {
              @if (!b.anchor || b.vsDiv !== 0) {
                <span class="keep-row best"><span class="badge warn" appTerm="best">{{ t.best }}</span> <strong>{{ b.name }}</strong><app-poedb-link [name]="b.name" />
                  <span class="muted" appTerm="worstNet">{{ t.worstLeague }}</span> <span class="mono" [class]="sign(b.worstNet)">{{ b.worstNet | pct: 0 }}</span>
                  <span class="muted" appTerm="expected">{{ t.expected }}</span> <span class="mono" [class]="sign(b.expected)">{{ b.expected | pct: 0 }}</span>
                  <span class="muted">{{ t.purchasingPower }}</span> <span class="mono" [class]="sign(b.vsBasket)">{{ b.vsBasket | pct: 0 }}</span>
                  @if (b.caveat) { <span class="caveat-tag" [title]="b.caveat" appTerm="caveat">{{ t.patch }}</span> }</span>
              }
            }
          </div>
        </section>
      } @else if (d.holdVerdict && c.profile.objective !== 'burn') {
        <section class="panel keep" data-help="today.keep">
          <div class="panel-head"><h2>{{ t.keepTitle }}</h2><a routerLink="/hold">{{ t.whereToHold }}</a></div>
          <p>{{ d.holdVerdict }}</p>
        </section>
      }

      @if (board(); as b) {
        <section class="panel" data-help="today.board">
          <div class="panel-head">
            <h2>{{ t.boardTitle }}</h2>
            <span class="muted">{{ t.board1 }}<span appTerm="expected">{{ t.expected }}</span>{{ t.board2(c.spanLabel) }}</span>
            @if (range(d.accuracy); as r) { <span class="muted" [title]="band(d.accuracy)" appTerm="margin">{{ t.margin(r) }}</span> }
          </div>
          <div class="board">
            @for (sec of b; track sec.key) {
              <section [attr.data-help]="sec.key === 'anchors' ? 'today.currency' : null">
                <h3>{{ sec.title }} <span class="rk">{{ sec.rank }}</span>
                  <a routerLink="/decide" [queryParams]="sec.verdict ? { verdict: sec.verdict } : { q: '' }">{{ t.allInDecide }}</a></h3>
                <table class="grid">
                  <thead><tr><th>{{ t.item }}</th>@if (sec.key === 'anchors') { <th appTerm="verdict">{{ t.verdict }}</th> }
                    <th class="num" appTerm="expected">{{ t.expected }}</th><th appTerm="confidence">{{ t.conf }}</th><th class="num" appTerm="worstNet">{{ t.worst }}</th><th>{{ t.why }}</th></tr></thead>
                  <tbody>
                    @for (r of sec.rows; track r.key) {
                      <tr [class.held]="!!r.held">
                        <td class="name">
                          @if (r.itemId) { <a [routerLink]="['/item', r.itemId]">{{ r.name }}</a> } @else { {{ r.name }} }
                          <app-poedb-link [name]="r.name" />
                          @if (r.held) { <span class="badge" appTerm="youHold">{{ t.youHold((r.held | compact)) }}</span> }
                        </td>
                        @if (sec.key === 'anchors') { <td><span [class]="'v ' + vcls(r.decision)" [appTerm]="vterm(r.decision)">{{ r.label }}</span></td> }
                        <td class="num exp" [class]="'num exp ' + sign(r.expected)" [title]="tipBand(t.expectedTip((r.expected | pct: 0)), d.accuracy)">{{ r.expected | pct: 0 }}</td>
                        <td>@if (r.confidence) { <span [class]="'conf ' + r.confidence">{{ confLabel(r.confidence) }}</span> }</td>
                        <td class="num" [class]="sign(r.worstNet)">{{ r.worstNet | pct: 0 }}</td>
                        <td class="why">{{ r.reason }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="6" class="muted">{{ t.noneQualifies }}</td></tr>
                    }
                  </tbody>
                </table>
              </section>
            }
          </div>
        </section>
      }

      <p class="muted basis" data-help="today.basis">
        <span appTerm="basis">{{ t.basis }}</span>: {{ d.basis }}.
        @if (d.basisLeagues.length) { {{ t.pastLeagues(d.basisLeagues.length, d.basisLeagues.join(', ')) }} }
        {{ t.smallSample }}
        @if (d.accuracy) { {{ t.moves1 }}<a routerLink="/track-record">{{ t.trackRecord }}</a>. }
        @else { <span class="label-tag" appTerm="unvalidated">{{ t.unvalidated }}</span> }
      </p>
    </ng-template></app-load-state>
  `,
})
export class TodayPage {
  private readonly api = inject(ApiService);
  private readonly clock = inject(ClockService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
  protected readonly confLabel = confLabel;

  private readonly view = inject(ViewService);
  protected readonly vcls = verdictCls;
  protected readonly vterm = verdictTerm;
  // League, span and rules come from the context bar (sent with every call): reload when it changes.
  protected readonly today = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.today(abortSignal) });
  protected readonly band = (a: AccuracyDto | null | undefined) => withBand('', a);
  protected readonly tipBand = withBand;
  protected readonly range = bandRange;
  protected readonly dto = computed(() => (this.today.hasValue() ? this.today.value() : null));
  /** Where-to-hold summary; a failure here only hides the card. */
  protected readonly store = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.store(abortSignal) });
  /** Decide's verdicts, already ordered by each verdict's rank key; a failure only hides the board. */
  protected readonly decide = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.decide(abortSignal) });
  /** The board: the top rows of each purpose, straight from Decide (no ranking here). */
  protected readonly board = computed(() => {
    if (!this.decide.hasValue()) return null;
    const rows = this.decide.value().rows;
    const anchor = (r: DecideRowDto) => r.kind === 'currency' && ANCHOR_NAMES.includes(r.name);
    const top = (v: string, n: number) => rows.filter((r) => r.decision === v && !anchor(r)).slice(0, n);
    return [
      { key: 'buy', title: T.secBuy, verdict: 'Buy', rank: RANKED_BY['Buy'], rows: top('Buy', 5) },
      { key: 'sell', title: T.secSell, verdict: 'SellNow', rank: RANKED_BY['SellNow'], rows: top('SellNow', 5) },
      { key: 'store', title: T.secStore, verdict: 'Store', rank: RANKED_BY['Store'], rows: rows.filter((r) => r.decision === 'Store') },
      { key: 'anchors', title: T.secAnchors, verdict: null, rank: T.anchorsRank,
        rows: byAnchorOrder(rows.filter((r) => anchor(r) && r.name !== YARDSTICK)) },
    ];
  });
  protected readonly storeDto = computed(() => (this.store.hasValue() ? this.store.value() : null));
  protected readonly storeAnchors = computed(() => byAnchorOrder((this.storeDto()?.rows ?? []).filter((r) => r.anchor)));

  protected readonly countdown = computed(() => {
    const start = this.dto()?.context.start;
    return start === null || start === undefined ? '—' : fmtDuration(start - this.clock.now());
  });
  protected readonly holdingsStale = computed(() => {
    const u = this.dto()?.holdingsUpdated;
    return u !== null && u !== undefined && this.clock.now() - u > STALE_HOLDINGS_SEC;
  });

  protected isPending(c: ContextDto): boolean {
    return c.pending || c.ageDays < 0;
  }
  protected updated(t: number): string {
    return fmtTime(t, this.clock.now());
  }
  protected capFirst(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

}
