import { Injectable, computed, inject, resource } from '@angular/core';
import { ApiService } from '../api/api.service';
import type { LeagueDto } from '../api/types';
import { ViewService } from './view.service';

/**
 * Leagues from the API and the one whose market data the pages show: the context bar's pick, or in automatic mode the
 * data league of your context (your league; before the planned 1.0 league exists, the current one).
 */
@Injectable({ providedIn: 'root' })
export class LeagueService {
  private readonly api = inject(ApiService);
  private readonly view = inject(ViewService);

  readonly leagues = resource({ loader: ({ abortSignal }) => this.api.leagues(abortSignal) });

  readonly list = computed<LeagueDto[]>(() => (this.leagues.hasValue() ? this.leagues.value() : []));

  readonly league = computed<LeagueDto | null>(() => {
    const all = this.list();
    const picked = this.view.league();
    const data = this.view.ctx()?.dataLeagueId ?? null;
    return all.find((l) => l.id === picked) ?? all.find((l) => l.id === data) ?? all.find((l) => l.isDefault) ?? all[0] ?? null;
  });

  readonly leagueId = computed(() => this.league()?.id ?? null);

  /** null = automatic. */
  select(id: number | null): void {
    this.view.setLeague(id);
  }
}
