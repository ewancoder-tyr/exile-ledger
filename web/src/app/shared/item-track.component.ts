import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { AccuracyDto, ItemTrackDto, TrackPointDto } from '../api/types';
import { fmtPct, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { TermDirective } from '../help/tip';
import { CAUTION, spanLabel } from './accuracy';
import { LoadStateComponent } from './load-state.component';
import { dict, plural } from '../core/i18n';

const T = dict({
  en: {
    title: 'Track record for this item',
    sub: ' · past leagues predicted with today\'s rules, then checked',
    asking: ' (asking prices)',
    empty: 'No checked predictions for this item.',
    fewer: 'show fewer spans',
    all: (n: number) => `show all ${n} spans`,
    everyItem: 'Every item together →',
    checks: (n: number) => `Each check (${n})`,
    league: 'League',
    span: 'Span',
    predictedTip: 'Predicted move from the other leagues (median), in Div',
    predicted: 'Predicted',
    actualTip: 'What the price actually did in that league',
    actual: 'Actual',
    resultTip: 'Direction right or wrong; \'in range\' = inside the other leagues\' own min..max',
    result: 'Result',
    pointTip: (lo: string, hi: string, n: number, confident: boolean) => `past range ${lo} .. ${hi} · ${n} league(s)${confident ? ' · confident' : ''}`,
    right: 'right',
    wrong: 'wrong',
    inRange: ' · in range',
    noChecks: 'no checks for these spans',
    picks: (n: number) => `Its past picks (${n})`,
    list: 'List',
    side: 'Side',
    expected: 'Expected',
    gainTip: 'What following the pick earned (or saved), after buying and selling costs',
    gain: 'Gain',
    paidOff: 'Paid off',
    yes: 'yes',
    no: 'no',
    code: (c: string) => c,
  },
  ru: {
    title: 'Точность прогнозов для этого предмета',
    sub: ' · прошлые лиги предсказаны по сегодняшним правилам, затем проверены',
    asking: ' (запрашиваемые цены)',
    empty: 'Для этого предмета нет проверенных прогнозов.',
    fewer: 'показать меньше периодов',
    all: (n) => `показать все периоды (${n})`,
    everyItem: 'Все предметы вместе →',
    checks: (n) => `Каждая проверка (${n})`,
    league: 'Лига',
    span: 'Период',
    predictedTip: 'Прогноз изменения по другим лигам (медиана), в Div',
    predicted: 'Прогноз',
    actualTip: 'Что цена на самом деле сделала в той лиге',
    actual: 'Факт',
    resultTip: 'Направление верно или нет; «в диапазоне» = внутри min..max других лиг',
    result: 'Итог',
    pointTip: (lo, hi, n, confident) => `прошлый диапазон ${lo} .. ${hi} · ${n} ${plural(n, 'лига', 'лиги', 'лиг')}${confident ? ' · уверенно' : ''}`,
    right: 'верно',
    wrong: 'неверно',
    inRange: ' · в диапазоне',
    noChecks: 'для этих периодов проверок нет',
    picks: (n) => `Его прошлые рекомендации (${n})`,
    list: 'Список',
    side: 'Сторона',
    expected: 'Ожидаемое',
    gainTip: 'Сколько принесло (или сберегло) следование рекомендации, после издержек на покупку и продажу',
    gain: 'Прибыль',
    paidOff: 'Окупилось',
    yes: 'да',
    no: 'нет',
    code: (c) => ({ buy: 'купить', sell: 'продать', currency: 'валюта' } as Record<string, string>)[c] ?? c,
  },
});

export interface SpanKey { from: string; to: string }

const DEFAULT_SPANS = 3;
const key = (s: SpanKey) => `${s.from}|${s.to}`;

/** Spans to show: those the page's advice uses (when the item has them), else the first three; all when asked. */
export function shownSpans(bySpan: readonly AccuracyDto[], focus: readonly SpanKey[], all: boolean): AccuracyDto[] {
  const rows = bySpan.filter((s) => s.mode === 'loo' && s.from !== 'all');
  const list = rows.length ? rows : bySpan.filter((s) => s.from !== 'all');
  if (all) return list;
  const want = new Set(focus.map(key));
  const hit = list.filter((s) => want.has(key(s)));
  return hit.length ? hit : list.slice(0, DEFAULT_SPANS);
}

/** "Track record for this item": per-span sentences, each past-league check, and (exchange items) the past picks. */
@Component({
  selector: 'app-item-track',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LoadStateComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    details.track > summary { cursor: pointer; list-style: none; }
    details.track > summary::-webkit-details-marker { display: none; }
    details.track > summary h2 { display: inline; }
    details.track > summary .chev { color: var(--muted); margin-right: 6px; }
    .spans { margin: 8px 0 10px; padding-left: 1.2em; }
    .spans li { margin-bottom: 4px; }
    .spans strong { color: var(--heading); }
    .row { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; margin-bottom: 6px; }
    .ok { color: var(--up); } .bad { color: var(--down); }
    .table-wrap { max-height: 420px; }
  `,
  template: `
    <section class="panel">
      <details class="track" [open]="open()" (toggle)="open.set($any($event.target).open)">
        <summary><span class="chev">{{ open() ? '▾' : '▸' }}</span><h2 appTerm="trackRecord">{{ t.title }}</h2>
          <span class="muted">{{ t.sub }}{{ kindNote() }}</span></summary>
        <app-load-state [res]="track" [empty]="!dto()" [emptyText]="t.empty"><ng-template>
          @let d = dto()!;
          <ul class="spans">
            @for (s of spans(); track s.from + s.to) {
              <li><strong>{{ label(s) }}:</strong> {{ s.summary }}</li>
            }
          </ul>
          <div class="row">
            @if (total() > spans().length || showAll()) {
              <button (click)="showAll.set(!showAll())">{{ showAll() ? t.fewer : t.all(total()) }}</button>
            }
            <span class="muted">{{ caution }} <a routerLink="/track-record">{{ t.everyItem }}</a></span>
          </div>
          <div [class.cols-2]="d.picks.length > 0">
            <div>
              <h3>{{ t.checks(points().length) }}</h3>
              <div class="table-wrap">
                <table class="grid">
                  <thead><tr><th>{{ t.league }}</th><th appTerm="span">{{ t.span }}</th>
                    <th class="num" appTerm="predicted" [title]="t.predictedTip">{{ t.predicted }}</th>
                    <th class="num" appTerm="actual" [title]="t.actualTip">{{ t.actual }}</th>
                    <th appTerm="result" [title]="t.resultTip">{{ t.result }}</th></tr></thead>
                  <tbody>
                    @for (p of points(); track $index) {
                      <tr>
                        <td>{{ p.league }}</td>
                        <td class="muted">{{ p.from }} → {{ p.to }}</td>
                        <td class="num" [class]="sign(p.predicted)" [title]="t.pointTip(pct(p.lo), pct(p.hi), p.n, p.confident)">{{ p.predicted | pct: 0 }}</td>
                        <td class="num" [class]="sign(p.actual)">{{ p.actual | pct: 0 }}</td>
                        <td>@if (p.directionRight) { <span class="ok">{{ t.right }}</span> } @else { <span class="bad">{{ t.wrong }}</span> }
                          @if (p.inRange) { <span class="muted">{{ t.inRange }}</span> }</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="5" class="muted">{{ t.noChecks }}</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
            @if (d.picks.length) {
              <div>
                <h3>{{ t.picks(d.picks.length) }}</h3>
                <div class="table-wrap">
                  <table class="grid">
                    <thead><tr><th>{{ t.league }}</th><th appTerm="span">{{ t.span }}</th><th appTerm="pickList">{{ t.list }}</th><th appTerm="pickSide">{{ t.side }}</th>
                      <th class="num" appTerm="predicted">{{ t.expected }}</th><th class="num" appTerm="actual">{{ t.actual }}</th>
                      <th class="num" appTerm="pickGain" [title]="t.gainTip">{{ t.gain }}</th><th appTerm="paidOff">{{ t.paidOff }}</th></tr></thead>
                    <tbody>
                      @for (p of d.picks; track $index) {
                        <tr>
                          <td>{{ p.league }}</td>
                          <td class="muted">{{ p.from }} → {{ p.to }}</td>
                          <td>{{ t.code(p.list) }}</td>
                          <td [class]="p.side === 'buy' ? 'up' : 'down'">{{ t.code(p.side) }}</td>
                          <td class="num" [class]="sign(p.expected)">{{ p.expected | pct: 0 }}</td>
                          <td class="num" [class]="sign(p.actual)">{{ p.actual | pct: 0 }}</td>
                          <td class="num" [class]="sign(p.gain)">{{ p.gain | pct: 0 }}</td>
                          <td>@if (p.hit) { <span class="ok">{{ t.yes }}</span> } @else { <span class="bad">{{ t.no }}</span> }</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }
          </div>
        </ng-template></app-load-state>
      </details>
    </section>
  `,
})
export class ItemTrackComponent {
  private readonly api = inject(ApiService);
  /** Exchange item id; or set `unique` instead. */
  readonly itemId = input<number | null>(null);
  readonly unique = input<{ name: string; baseType: string | null } | null>(null);
  /** Spans the page's advice uses; shown first. */
  readonly focus = input<readonly SpanKey[]>([]);

  protected readonly sign = signClass;
  protected readonly caution = CAUTION;
  protected readonly t = T;
  protected readonly open = signal(true);
  protected readonly showAll = signal(false);

  protected readonly track = resource({
    params: () => {
      const u = this.unique(), id = this.itemId();
      if (u) return { kind: 'unique' as const, name: u.name, baseType: u.baseType };
      return id !== null && Number.isFinite(id) ? { kind: 'item' as const, id } : undefined;
    },
    loader: ({ params: p, abortSignal }) =>
      p.kind === 'unique' ? this.api.backtestUnique(p.name, p.baseType, abortSignal) : this.api.backtestItem(p.id, abortSignal),
  });
  protected readonly dto = computed<ItemTrackDto | null>(() => (this.track.hasValue() ? this.track.value() : null));
  protected readonly spans = computed(() => shownSpans(this.dto()?.bySpan ?? [], this.focus(), this.showAll()));
  protected readonly total = computed(() => shownSpans(this.dto()?.bySpan ?? [], [], true).length);
  protected readonly points = computed<TrackPointDto[]>(() => {
    const want = new Set(this.spans().map(key));
    return (this.dto()?.points ?? []).filter((p) => want.has(key(p)));
  });
  protected readonly kindNote = computed(() => (this.unique() ? T.asking : ''));

  protected label(s: AccuracyDto): string { return spanLabel(s); }
  protected pct(v: number): string { return fmtPct(v, 0); }
}
