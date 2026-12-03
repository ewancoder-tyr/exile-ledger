import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AccuracyDto } from '../api/types';
import { TermDirective } from '../help/tip';
import { CAUTION, Calls, accuracyLine, accuracyTip, bandSentence, hitText, measured, smallSample, spanLabel } from './accuracy';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    trackRecord: 'Track record:',
    fewChecks: 'few checks',
    why: 'why?',
    measuredOn: (span: string, unique: boolean, forward: boolean) =>
      `Measured on ${span}${unique ? ' (uniques, asking prices)' : ''}: each past league predicted ${forward ? 'only from the leagues before it' : 'from the other leagues'}, with the rules the site uses now.`,
    everySpan: 'Track record for every span →',
    notMeasured: 'not yet measured',
    noBacktest: 'No backtest covers this yet. ',
    unvalidated: 'unvalidated',
    badgeTip: (line: string, band: string, caution: string) => `Track record: ${line}\n${band}\n${caution}\nClick for the track record.`,
  },
  ru: {
    trackRecord: 'Точность:',
    fewChecks: 'мало проверок',
    why: 'почему?',
    measuredOn: (span, unique, forward) =>
      `Измерено (${span}${unique ? '; уникальные предметы, запрашиваемые цены' : ''}): каждая прошлая лига предсказана ${forward ? 'только по лигам до неё' : 'по остальным лигам'}, с правилами, которые сайт использует сейчас.`,
    everySpan: 'Точность по всем периодам →',
    notMeasured: 'ещё не измерена',
    noBacktest: 'Это ещё не покрыто бэктестом. ',
    unvalidated: 'не проверено',
    badgeTip: (line, band, caution) => `Точность: ${line}\n${band}\n${caution}\nНажмите, чтобы открыть точность прогнозов.`,
  },
});

/**
 * "Track record: right 83% · 80% landed -67%…+203% of the prediction · 5 leagues". Click to expand the API's
 * sentence, the caution and a link to the track-record page. Without a measured accuracy it keeps the "unvalidated" tag.
 */
@Component({
  selector: 'app-accuracy-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TermDirective],
  host: { class: 'acc-host' },
  styles: `
    :host { display: inline-block; min-width: 0; }
    :host:has(details[open]) { flex-basis: 100%; }
    details > summary { cursor: pointer; list-style: none; display: inline; }
    details > summary::-webkit-details-marker { display: none; }
    .k { color: var(--accent); font-weight: 600; margin-right: .3em; }
    summary .line { color: var(--text); }
    summary .more { color: var(--ex); margin-left: 4px; }
    .body { margin-top: 6px; padding: 8px 12px; border-left: 3px solid var(--ex); background: var(--note-info-bg);
      border-radius: 0 3px 3px 0; max-width: 900px; }
    .body p { margin: 0 0 6px; }
    .badge { margin-left: 6px; }
  `,
  template: `
    @if (a(); as a) {
      <details>
        <summary [title]="tip()"><span class="k" appTerm="trackRecord">{{ t.trackRecord }}</span> <span class="line">{{ line() }}</span>
          @if (small()) { <span class="badge warn" appTerm="fewChecks">{{ t.fewChecks }}</span> }
          <span class="more">{{ t.why }}</span></summary>
        <div class="body">
          <p>{{ a.summary }}</p>
          <p class="muted">{{ t.measuredOn(span(), a.kind === 'unique', a.mode === 'forward') }}
            {{ caution }}</p>
          <a routerLink="/track-record">{{ t.everySpan }}</a>
        </div>
      </details>
    } @else {
      <span class="muted"><span class="k" appTerm="trackRecord">{{ t.trackRecord }}</span> {{ t.notMeasured }}</span>
      <span class="label-tag" appTerm="unvalidated" [title]="t.noBacktest + caution">{{ t.unvalidated }}</span>
    }
  `,
})
export class AccuracyNoteComponent {
  readonly acc = input<AccuracyDto | null | undefined>(null);
  /** 'hold' leads with the "hold X instead of Divines" checks (Where to keep wealth). */
  readonly focus = input<'direction' | 'hold'>('direction');
  readonly calls = input<Calls>('confident');
  protected readonly caution = CAUTION;
  protected readonly t = T;
  protected readonly a = computed(() => { const a = this.acc(); return measured(a) ? a : null; });
  protected readonly line = computed(() => { const a = this.a(); return a ? accuracyLine(a, this.focus(), this.calls()) : ''; });
  protected readonly tip = computed(() => { const a = this.a(); return a ? accuracyTip(a) : ''; });
  protected readonly small = computed(() => { const a = this.a(); return !!a && smallSample(a, this.focus()); });
  protected readonly span = computed(() => { const a = this.a(); return a ? spanLabel(a) : ''; });
}

/** Compact chip for a column header: "right 95%", the margin in its tooltip, links to the track record. */
@Component({
  selector: 'app-accuracy-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styles: `
    a { font: .6875rem var(--mono); padding: 1px 6px; margin-left: 6px; border-radius: 8px; border: 1px solid var(--ex-border);
      color: var(--ex); white-space: nowrap; }
    a:hover { text-decoration: none; border-color: var(--ex); }
  `,
  template: `
    @if (a(); as a) {
      <a routerLink="/track-record" [title]="tip()" (click)="$event.stopPropagation()">{{ text() }}</a>
    }
  `,
})
export class AccuracyBadgeComponent {
  readonly acc = input<AccuracyDto | null | undefined>(null);
  readonly calls = input<Calls>('all');
  protected readonly a = computed(() => { const a = this.acc(); return measured(a) ? a : null; });
  protected readonly text = computed(() => { const a = this.a(); return a ? hitText(a, this.calls()) : ''; });
  protected readonly tip = computed(() => {
    const a = this.a();
    return a ? T.badgeTip(accuracyLine(a, 'direction', this.calls()), bandSentence(a), CAUTION) : '';
  });
}
