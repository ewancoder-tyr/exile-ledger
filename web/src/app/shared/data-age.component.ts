import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TermDirective } from '../help/tip';
import { ClockService } from '../core/clock.service';
import { fmtAsOf } from '../core/format';
import { RU } from '../core/i18n';

/** Labels callers pass in English, shown in Russian when the page is. The header passes its own (already translated) label. */
const LABEL_RU: Readonly<Record<string, string>> = { stats: 'статистика', data: 'данные', 'newest hour': 'последний час' };
const NEWEST = new Set(['newest hour', 'последний час']);

/** "stats as of 14:00, 1 h 20 min ago" (Asia/Tbilisi). Hour H is complete at H+1h, so we show the hour's end. */
@Component({
  selector: 'app-data-age',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TermDirective],
  template: `<span class="data-age" [class.stale]="stale()" [appTerm]="newest() ? 'newestHour' : 'dataAge'">{{ shown() }} {{ text() }}</span>`,
})
export class DataAgeComponent {
  private readonly clock = inject(ClockService);
  /** Start of the newest hour (unix seconds). */
  readonly hour = input<number | null | undefined>(null);
  readonly label = input('data');
  protected readonly shown = computed(() => (RU ? LABEL_RU[this.label()] ?? this.label() : this.label()));
  protected readonly newest = computed(() => NEWEST.has(this.label()));

  private readonly end = computed(() => {
    const h = this.hour();
    return h === null || h === undefined ? null : h + 3600;
  });
  protected readonly text = computed(() => fmtAsOf(this.end(), this.clock.now()));
  protected readonly stale = computed(() => {
    const e = this.end();
    return e === null || this.clock.now() - e > 3 * 3600;
  });
}
