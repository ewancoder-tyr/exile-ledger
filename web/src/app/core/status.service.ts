import { DestroyRef, Injectable, computed, inject, resource } from '@angular/core';
import { ApiService } from '../api/api.service';

/** /api/status, refreshed every minute (newest stored hour, backfill progress), and data health every five minutes. */
@Injectable({ providedIn: 'root' })
export class StatusService {
  private readonly api = inject(ApiService);
  readonly status = resource({ loader: ({ abortSignal }) => this.api.status(abortSignal) });
  readonly value = computed(() => (this.status.hasValue() ? this.status.value() : null));
  /** Data health, refreshed every five minutes: the header warns when a source falls behind. */
  readonly health = resource({ loader: ({ abortSignal }) => this.api.dataHealth(abortSignal) });
  readonly lagging = computed(() => (this.health.hasValue() ? (this.health.value()?.sources ?? []).filter((s) => s.state === 'behind' || s.state === 'failing') : []));
  readonly backfilling = computed(() => {
    const s = this.value();
    return s !== null && s.backfillPercent < 99;
  });

  constructor() {
    const id = setInterval(() => this.status.reload(), 60_000);
    const hid = setInterval(() => this.health.reload(), 300_000);
    inject(DestroyRef).onDestroy(() => { clearInterval(id); clearInterval(hid); });
  }
}
