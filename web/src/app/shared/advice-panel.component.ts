import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { DecideRowDto } from '../api/types';
import { ANCHOR_NAMES } from '../core/anchors';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { ViewService } from '../core/view.service';
import { TermDirective } from '../help/tip';
import { LoadStateComponent } from './load-state.component';
import { PoedbLinkComponent } from './poedb-link.component';
import { dict } from '../core/i18n';
import { YARDSTICK } from '../core/unit';

const T = dict({
  en: {
    title: 'Best answers',
    modeTip: 'Sets the span in the context bar: every page follows',
    now: 'now → your horizon',
    launch: 'at league launch',
    launchTip: 'What past leagues did in their first days (day 0–3 → 7–14): the playbook for a fresh league (1.0)',
    span: 'span',
    yourHorizon: 'your horizon',
    rankedBy: 'ranked by ',
    expected: 'Expected',
    sameNumbers: ', the same numbers ',
    decide: 'Decide',
    shows: ' shows',
    anchorNote: 'Whether {O1} and {T1} usually gain or lose against the {U1} over the span: the convert-or-keep call.',
    anchorHead: '{O1} and {T1} vs {U1}:',
    noAnchor: 'no clear pattern for {O1} or {T1} vs {U1} over this span, so no conversion needed',
    keepIn: 'Keep wealth in',
    worst: 'worst league',
    buy: 'Buy / invest',
    all: (n: number) => `all ${n} →`,
    sellNow: 'Sell now',
    sellOrder: 'biggest expected loss first',
    foot: 'Decide\'s verdicts over the context bar\'s span and rules: a buy rose against {Us} in past leagues even in its worst league, after costs, and is liquid; a sell usually falls. Expected is the past leagues\' median, pulled towards 0 when few agree, after the round-trip cost. Hover a line for the reason. You place every order yourself.',
    nothing: 'Nothing clears the rules right now. That is an answer too: no strong historical pattern for this span.',
    conf: (c: string) => c,
  },
  ru: {
    title: 'Лучшие ответы',
    modeTip: 'Задаёт период в панели контекста: за ним следуют все страницы',
    now: 'сейчас → ваш горизонт',
    launch: 'на старте лиги',
    launchTip: 'Что было в прошлых лигах в первые дни (день 0–3 → 7–14): план действий для новой лиги (1.0)',
    span: 'период',
    yourHorizon: 'ваш горизонт',
    rankedBy: 'сортировка по «',
    expected: 'Ожидаемому',
    sameNumbers: '», те же числа, что на странице ',
    decide: '«Решить»',
    shows: '',
    anchorNote: 'Обычно ли {O1} и {T1} растут или падают к {U1} за этот период: обменивать или оставить.',
    anchorHead: '{O1} и {T1} к {U1}:',
    noAnchor: 'у {O1} и {T1} к {U1} нет явной закономерности за этот период, так что обменивать не нужно',
    keepIn: 'Храните капитал в',
    worst: 'худшая лига',
    buy: 'Купить / вложить',
    all: (n) => `все ${n} →`,
    sellNow: 'Продать сейчас',
    sellOrder: 'сначала самые большие ожидаемые потери',
    foot: 'Вердикты страницы «Решить» по периоду и правилам из панели контекста: покупка росла к {U1} в прошлых лигах даже в своей худшей лиге после издержек и ликвидна; продажа обычно падает. Ожидаемое — медиана прошлых лиг, сдвинутая к 0, когда согласны немногие, после стоимости покупки и продажи. Наведите на строку, чтобы увидеть причину. Каждый ордер вы размещаете сами.',
    nothing: 'Сейчас ничего не проходит правила. Это тоже ответ: для этого периода нет сильной исторической закономерности.',
    conf: (c) => ({ high: 'высокая', medium: 'средняя', low: 'низкая' } as Record<string, string>)[c] ?? c,
  },
});

/** How many picks each list shows; Decide has the rest. */
const TOP = 5;

/**
 * "What should I buy / sell?" — the best answers per purpose, straight from Decide's verdicts over the context bar's span
 * and rules, so the numbers here are the same Expected that Decide, Today and Where to hold show. Ex and Chaos against the
 * Divine on top, then where to keep wealth, the top buys and the top sells.
 */
@Component({
  selector: 'app-advice-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, LoadStateComponent, PoedbLinkComponent, TermDirective, ...FORMAT_PIPES],
  template: `
    <section class="panel advice">
      <div class="panel-head">
        <h2>{{ t.title }}</h2>
        <div class="seg" data-help="advice.mode" [title]="t.modeTip">
          <button [class.on]="!launch()" (click)="view.setSpan(null, null)" appTerm="adviceNow">{{ t.now }}</button>
          <button [class.on]="launch()" (click)="view.setSpan(0, 2)" appTerm="launchPlaybook"
            [title]="t.launchTip">{{ t.launch }}</button>
        </div>
        @if (dto(); as d) {
          <span class="muted"><span class="horizon" appTerm="phase">{{ t.span }} {{ d.from }} → {{ d.to }}</span>@if (d.horizon && !view.customSpan()) { · {{ t.yourHorizon }} {{ d.horizon }} }
            · {{ t.rankedBy }}<span appTerm="expected">{{ t.expected }}</span>{{ t.sameNumbers }}<a routerLink="/decide" [queryParams]="view.q()">{{ t.decide }}</a>{{ t.shows }}</span>
        }
      </div>
      <app-load-state [res]="decide"><ng-template>
        <div class="currency" data-help="advice.keep">
          <strong appTerm="anchor" [termNote]="t.anchorNote">{{ t.anchorHead }}</strong>
          @for (c of anchors(); track c.key) {
            <span class="cur" [class]="sign(c.expected)" [title]="c.reason">{{ c.name }}: {{ c.label }} ({{ c.expected | pct: 0 }})</span>
          } @empty {
            <span class="muted">{{ t.noAnchor }}</span>
          }
          @if (store(); as s) {
            <span class="cur" [title]="s.reason"><span appTerm="vStore">{{ t.keepIn }}</span>: {{ s.name }}@if (s.name !== yardstick) { ({{ s.expected | pct: 0 }}, {{ t.worst }} {{ s.worstNet | pct: 0 }}) }</span>
          }
        </div>
        <div class="cols-2">
          <div data-help="advice.buy">
            <h3 class="up"><span appTerm="vBuy">{{ t.buy }}</span> <a class="all" routerLink="/decide" [queryParams]="link('Buy')">{{ t.all(count('Buy')) }}</a></h3>
            <ng-container *ngTemplateOutlet="list; context: { $implicit: buys() }" />
          </div>
          <div data-help="advice.sell">
            <h3 class="down"><span appTerm="vSellNow">{{ t.sellNow }}</span> <span class="muted">{{ t.sellOrder }}</span>
              <a class="all" routerLink="/decide" [queryParams]="link('SellNow')">{{ t.all(count('SellNow')) }}</a></h3>
            <ng-container *ngTemplateOutlet="list; context: { $implicit: sells() }" />
          </div>
        </div>
        <p class="muted small">{{ t.foot }}</p>
      </ng-template></app-load-state>
    </section>

    <ng-template #list let-rows>
      <ol class="picks">
        @for (p of asRows(rows); track p.key) {
          <li [title]="p.reason">
            <div class="row1">
              @if (p.kind === 'currency' && p.itemId) { <a [routerLink]="['/item', p.itemId]" [queryParams]="view.q()">{{ p.name }}</a> }
              @else if (p.uniqueKey) { <a routerLink="/uniques" [queryParams]="{ u: p.uniqueKey }">{{ p.name }}</a> }
              @else { {{ p.name }} }
              <app-poedb-link [name]="p.name" />
              <span class="muted">{{ p.group }}</span>
              @if (p.confidence) { <span class="conf" appTerm="confidence">{{ t.conf(p.confidence) }}</span> }
              <span class="num" [class]="sign(p.expected)">{{ p.expected | pct: 0 }}</span>
            </div>
            <div class="row2 muted">{{ p.reason }}</div>
          </li>
        } @empty {
          <li class="muted">{{ t.nothing }}</li>
        }
      </ol>
    </ng-template>
  `,
  styles: `
    .picks { margin: 0; padding-left: 1.4em; }
    .picks li { margin: 0 0 8px; }
    .row1 { display: flex; gap: 8px; align-items: baseline; }
    .row1 .num { margin-left: auto; font-weight: 600; }
    .row2 { font-size: .75rem; }
    .conf { font: .625rem var(--mono); padding: 0 5px; border: 1px solid var(--border); border-radius: 6px; color: var(--muted); }
    h3 { margin: 4px 0 6px; font-size: .875rem; }
    h3 .all { font: .75rem var(--sans); margin-left: 8px; }
    h3 .muted { font: .75rem var(--sans); }
    .small { font-size: .75rem; }
    .currency { display: flex; gap: 12px; flex-wrap: wrap; align-items: baseline; margin: 2px 0 10px; }
    .cur { font-weight: 600; }
    .horizon { color: var(--ex); }
  `,
})
export class AdvicePanelComponent {
  private readonly api = inject(ApiService);
  protected readonly view = inject(ViewService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly yardstick = YARDSTICK;

  protected readonly decide = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.decide(abortSignal) });
  protected readonly dto = computed(() => (this.decide.hasValue() ? this.decide.value() : null));
  private readonly rows = computed<readonly DecideRowDto[]>(() => this.dto()?.rows ?? []);

  /** The launch playbook is the span day 0–3 → day 7–14. */
  protected readonly launch = computed(() => this.view.from() === 0 && this.view.to() === 2);
  protected readonly anchors = computed(() =>
    ANCHOR_NAMES.filter((n) => n !== YARDSTICK).map((n) => this.rows().find((r) => r.kind === 'currency' && r.name === n))
      .filter((r): r is DecideRowDto => !!r && r.expected !== null && r.expected !== undefined));
  /** Where to keep wealth: the store-of-value row that is not the Divine, else the Divine. */
  protected readonly store = computed(() => {
    const stores = this.rows().filter((r) => r.decision === 'Store');
    return stores.find((r) => r.name !== YARDSTICK) ?? stores[0] ?? null;
  });
  protected readonly buys = computed(() => this.rows().filter((r) => r.decision === 'Buy').slice(0, TOP));
  protected readonly sells = computed(() => this.rows().filter((r) => r.decision === 'SellNow').slice(0, TOP));

  protected count(decision: string): number { return this.dto()?.counts.find((c) => c.decision === decision)?.count ?? 0; }
  protected link(verdict: string): Record<string, string | number> { return { ...this.view.q(), verdict }; }
  protected asRows(rows: unknown): readonly DecideRowDto[] { return rows as readonly DecideRowDto[]; }
}
