import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { DataSourceDto } from '../api/types';
import { ClockService } from '../core/clock.service';
import { fmtAsOf, fmtDuration } from '../core/format';
import { StatusService } from '../core/status.service';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { dict, plural } from '../core/i18n';
import { LoadStateComponent } from '../shared/load-state.component';

const T = dict({
  en: {
    justNow: 'just now',
    ago: (d: string) => `${d} ago`,
    never: 'never',
    states: { ok: 'up to date', behind: 'behind', failing: 'failing', waiting: 'no data yet' } as Record<string, string>,
    title: 'Data health',
    sub: 'every background source, refreshed every five minutes',
    empty: 'No sources reported.',
    needAttention: (n: number) => `${n} source(s) need attention.`,
    allOk: 'Everything is up to date.',
    waiting: (n: number) => `(${n} waiting for their first data)`,
    catchup: `After any downtime each source fills in what it missed on its own: the exchange history fetches every missing hour, poe2scout every missing day. poe.ninja keeps no history, so its hourly snapshots have holes for the time the app was down; poe2scout's daily prices cover those days.`,
    thSource: 'Source',
    thState: 'State',
    thNewest: 'Newest data',
    thLastRun: 'Last run',
    thRefreshed: 'Refreshed',
    thHoles: 'Holes / last error',
    none: 'none',
    noneYet: 'none yet',
  },
  ru: {
    justNow: 'только что',
    ago: (d) => `${d} назад`,
    never: 'никогда',
    states: { ok: 'актуально', behind: 'отстаёт', failing: 'ошибка', waiting: 'данных пока нет' },
    title: 'Состояние данных',
    sub: 'все фоновые источники, обновляется каждые пять минут',
    empty: 'Источники не сообщили о себе.',
    needAttention: (n) => `${n} ${plural(n, 'источник требует', 'источника требуют', 'источников требуют')} внимания.`,
    allOk: 'Всё актуально.',
    waiting: (n) => `(${n} ${plural(n, 'ждёт', 'ждут', 'ждут')} первых данных)`,
    catchup: `После любого простоя каждый источник сам догружает пропущенное: история биржи загружает каждый недостающий час, poe2scout — каждый недостающий день. poe.ninja не хранит историю, поэтому в его почасовых снимках остаются пропуски на время простоя; дневные цены poe2scout покрывают эти дни.`,
    thSource: 'Источник',
    thState: 'Состояние',
    thNewest: 'Новейшие данные',
    thLastRun: 'Последний запуск',
    thRefreshed: 'Обновление',
    thHoles: 'Пропуски / последняя ошибка',
    none: 'нет',
    noneYet: 'пока нет',
  },
});

/** "3 h ago", or "never". */
export function ago(t: number | null | undefined, now: number): string {
  return typeof t === 'number' ? (now - t < 60 ? T.justNow : T.ago(fmtDuration(now - t))) : T.never;
}

export const STATE_LABEL: Record<string, string> = T.states;

// Data health: every background source, how fresh its newest data is, when it last ran, and its holes. The states
// come from the API; this page only lists them.
@Component({
  selector: 'app-data-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadStateComponent, PageHelpComponent, TermDirective],
  styles: `
    .st { font: .6875rem var(--mono); padding: 0 7px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; }
    .st.ok { color: var(--up); border-color: var(--up); }
    .st.behind { color: var(--warn); border-color: var(--warn); }
    .st.failing { color: var(--down); border-color: var(--down); }
    .st.waiting { color: var(--muted); }
    td.err { color: var(--down); font-size: .75rem; max-width: 360px; }
    td.small { font-size: .75rem; color: var(--muted); max-width: 360px; }
    .summary { font-size: .9375rem; color: var(--heading); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}</span>
    </div>
    <app-page-help key="data" />
    <app-load-state [res]="status.health" [empty]="!rows().length" [emptyText]="t.empty">
      <ng-template>
        <section class="panel">
          <p class="summary" data-help="data.summary">{{ lagging() ? t.needAttention(lagging()) : t.allOk }}
            @if (waiting()) { <span class="muted">{{ t.waiting(waiting()) }}</span> }</p>
          <p class="muted" data-help="data.catchup">{{ t.catchup }}</p>
          <div class="table-wrap" data-help="data.table">
            <table class="grid">
              <thead><tr><th appTerm="dataSource">{{ t.thSource }}</th><th appTerm="sourceState" data-help="data.state">{{ t.thState }}</th><th appTerm="newestData" data-help="data.newest">{{ t.thNewest }}</th>
                <th appTerm="lastRun">{{ t.thLastRun }}</th><th appTerm="refreshEvery">{{ t.thRefreshed }}</th><th appTerm="holes" data-help="data.holes">{{ t.thHoles }}</th></tr></thead>
              <tbody>
                @for (s of rows(); track s.key) {
                  <tr>
                    <td>{{ s.label }}@if (s.detail) {<div class="muted" style="font-size: .6875rem">{{ s.detail }}</div>}</td>
                    <td><span class="st" [class]="'st ' + s.state" [appTerm]="'state_' + s.state">{{ stateLabel[s.state] ?? s.state }}</span></td>
                    <td class="mono">{{ asOf(s.newest) }}</td>
                    <td class="mono">{{ ago(s.lastSuccess) }}</td>
                    <td class="small">{{ s.every }}</td>
                    @if (s.lastError) { <td class="err">{{ s.lastError }} ({{ ago(s.lastErrorAt) }})</td> }
                    @else { <td class="small">{{ s.gaps ?? t.none }}</td> }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      </ng-template>
    </app-load-state>
  `,
})
export class DataPage {
  protected readonly status = inject(StatusService);
  private readonly clock = inject(ClockService);
  protected readonly t = T;
  protected readonly stateLabel = STATE_LABEL;
  protected readonly rows = computed<DataSourceDto[]>(() => (this.status.health.hasValue() ? this.status.health.value()?.sources ?? [] : []));
  protected readonly waiting = computed(() => this.rows().filter((s) => s.state === 'waiting').length);
  protected readonly lagging = computed(() => this.rows().filter((s) => s.state === 'behind' || s.state === 'failing').length);
  protected asOf(t: number | null | undefined): string { return typeof t === 'number' ? fmtAsOf(t, this.clock.now()) : T.noneYet; }
  protected ago(t: number | null | undefined): string { return ago(t, this.clock.now()); }
}
