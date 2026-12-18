import { DOCUMENT, Injectable, computed, effect, inject, linkedSignal, resource, signal, untracked } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ApiService } from '../api/api.service';
import type { ContextDto, DecideThresholdsDto } from '../api/types';
import { AuthService } from './auth.service';
import { dict } from './i18n';
import { IN_DIV, U, type AnchorRates } from './unit';
import { RatesService } from './rates.service';

/** The shared rules every page reads (the sell bar in Exalted plus the verdict thresholds). */
export type Rules = DecideThresholdsDto;
export type RuleKey = keyof Rules;

/** full: every column and every row, the whole data set. focus: the columns you chose and no noise rows. */
export type ViewMode = 'full' | 'focus';

/** Query parameter names the API reads for each rule (see ViewQuery.cs). */
const RULE_PARAM: Record<RuleKey, string> = {
  minSellEx: 'minSellEx', minLeagues: 'minLeagues', minAgree: 'minAgree', holdMove: 'holdMove', fallMove: 'fallMove', minVolDiv: 'minVol',
};

type RuleText = Record<RuleKey, { label: string; tip: string }>;
const RT = dict<RuleText & { divPerDay: (v: number, unit: string) => string }>({
  en: {
    minSellEx: { label: 'Sell bar',
      tip: 'Worth less than this many Exalted and no clear rise ahead: vendor it. Also the loot lists\' and loot filter\'s highlight line. 0 switches the bar off.' },
    minLeagues: { label: 'Past leagues needed',
      tip: 'History a verdict needs; fewer leagues means more verdicts and less certainty. In Focus mode, rows with fewer leagues are hidden.' },
    minAgree: { label: 'Leagues agreeing', tip: 'Share of past leagues that must move the same way as the median.' },
    holdMove: { label: 'Rise to hold for',
      tip: 'Median rise in {Us} by the end of the span, after the cost of selling later, that makes it a buy or a hold.' },
    fallMove: { label: 'Fall to sell ahead of', tip: 'Median fall in {Us} by the end of the span that makes it "sell now".' },
    minVolDiv: { label: 'Liquid from',
      tip: '{Us} traded per day an exchange item needs to count as liquid: buyable and sellable in size. In Focus mode, thinner markets are hidden.' },
    divPerDay: (v: number, unit: string) => `${v} ${unit}/day`,
  },
  ru: {
    minSellEx: { label: 'Порог продажи',
      tip: 'Стоит меньше стольких Exalted и явного роста впереди нет: продайте торговцу. Это же линия подсветки в списках добычи и в фильтре добычи. 0 отключает порог.' },
    minLeagues: { label: 'Нужно прошлых лиг',
      tip: 'Сколько истории нужно для вердикта: меньше лиг — больше вердиктов и меньше уверенности. В режиме «Фокус» строки с меньшим числом лиг скрыты.' },
    minAgree: { label: 'Согласных лиг', tip: 'Доля прошлых лиг, которые должны двигаться в ту же сторону, что и медиана.' },
    holdMove: { label: 'Рост, ради которого держать',
      tip: 'Медианный рост в {U1} к концу периода (после издержек на продажу позже), при котором предмет стоит купить или держать.' },
    fallMove: { label: 'Падение, до которого продать',
      tip: 'Медианное падение в {U1} к концу периода, при котором вердикт — «Продать сейчас».' },
    minVolDiv: { label: 'Ликвиден от',
      tip: 'Сколько {U1} в день должно торговаться предметом биржи, чтобы он считался ликвидным: можно купить и продать в объёме. В режиме «Фокус» более тонкие рынки скрыты.' },
    divPerDay: (v, unit) => `${v} ${unit}/день`,
  },
});

/** The rule controls, in the order the rules bar shows them. Every one goes down to zero (past leagues: one). */
export const RULES: readonly { key: RuleKey; label: string; min: number; max: number; step: number; tip: string; term: string }[] = [
  { key: 'minSellEx', ...RT.minSellEx, min: 0, max: 200, step: 1, term: 'sellBar' },
  { key: 'minLeagues', ...RT.minLeagues, min: 1, max: 6, step: 1, term: 'minLeagues' },
  { key: 'minAgree', ...RT.minAgree, min: 0, max: 1, step: 0.05, term: 'minAgree' },
  { key: 'holdMove', ...RT.holdMove, min: 0, max: 1, step: 0.01, term: 'holdMove' },
  { key: 'fallMove', ...RT.fallMove, min: 0, max: 1, step: 0.01, term: 'fallMove' },
  { key: 'minVolDiv', ...RT.minVolDiv, min: 0, max: 500, step: 5, term: 'minLiq' },
];

/** A rule's value in words. The liquidity line is stored in Div; give `perDiv` (ViewService.perDiv) to show it in the site's unit. */
export function ruleText(key: RuleKey, v: number, perDiv?: number): string {
  return key === 'minSellEx' ? `${v} Ex` : key === 'minLeagues' ? String(v) : key === 'minVolDiv' ? (perDiv === undefined ? RT.divPerDay(v, 'Div') : RT.divPerDay(Math.round(v * perDiv), U)) : `${Math.round(v * 100)}%`;
}

const KEY = { league: 'view.league', from: 'view.from', to: 'view.to', rules: 'view.rules', mode: 'view.mode', help: 'view.help' } as const;

/**
 * The view context the context bar sets and every page follows: which league, which span (from → to, by default now →
 * your horizon), which rules, Focus or Full mode, help on or off. League and span live in the URL too (shareable) and in
 * localStorage (they survive navigation and reloads). Rules belong to the profile when signed in (one set for the site,
 * the Telegram bot included); signed out, they stay in this browser.
 * <p>Every API GET carries {@link query} (ApiService.extraQuery), and resources include {@link key} in their params so
 * they reload when the context changes. The API resolves it all in one place (ViewQuery.cs → PlayerApi.ContextAsync).</p>
 */
@Injectable({ providedIn: 'root' })
export class ViewService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);

  /** The picked league id; null = automatic (your profile's league: the planned 1.0 league before it starts). */
  readonly league = signal<number | null>(num(this.read(KEY.league)));
  /** The picked span (phase indices); null = now / your horizon. */
  readonly from = signal<number | null>(num(this.read(KEY.from)));
  readonly to = signal<number | null>(num(this.read(KEY.to)));
  /** Signed out: rule overrides kept in this browser. Signed in, rules live in the profile. */
  private readonly localRules = signal<Partial<Rules> | null>(parse(this.read(KEY.rules)));
  readonly mode = signal<ViewMode>(this.read(KEY.mode) === 'focus' ? 'focus' : 'full');
  /** Page guides (the green help bars): off until the reader turns them on from the context bar or a page's "? Guide" pill. */
  readonly helpOn = signal(this.read(KEY.help) === '1');
  /** Bumped when the profile's rules change, so everything reloads. */
  private readonly rev = signal(0);

  readonly focus = computed(() => this.mode() === 'focus');

  /** The parameters every API call carries. */
  readonly query = computed<Record<string, number>>(() => {
    const q: Record<string, number> = {};
    const l = this.league(), f = this.from(), t = this.to();
    if (l !== null) q['league'] = l;
    if (f !== null) q['from'] = f;
    if (t !== null) q['to'] = t;
    const r = this.auth.signedIn() ? null : this.localRules();
    if (r) for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && Number.isFinite(v)) q[RULE_PARAM[k as RuleKey]] = v;
    return q;
  });
  /** Include in a resource's params so it reloads when the context changes. */
  readonly key = computed(() => JSON.stringify(this.query()) + '#' + this.rev() + (this.auth.signedIn() ? 'u' : ''));

  /** The resolved context: league name, span labels, phases, the rules in force, the data league. */
  readonly context = resource({ params: () => this.key(), loader: ({ abortSignal }) => this.api.context(abortSignal) });
  /** Keeps the last value while a new context loads, so the bar does not flicker. */
  readonly ctx = linkedSignal<ContextDto | null, ContextDto | null>({
    source: () => (this.context.hasValue() ? this.context.value() : null),
    computation: (v, prev) => v ?? prev?.value ?? null,
  });
  readonly rules = computed<Rules | null>(() => this.ctx()?.thresholds ?? null);
  /** Units per Divine: turns Div-based rules into the site's unit (1 when that is Div). */
  readonly perDiv = computed(() => this.ctx()?.unitPerDiv ?? 1);
  /** The liquidity line in the site's unit, as the API's volumes are. */
  readonly minVol = computed(() => {
    const v = (this.rules()?.minVolDiv ?? 0) * this.perDiv();
    return IN_DIV ? v : Math.round(v);
  });
  /** The live anchor rates, for showing a value in all three currencies. */
  readonly rates = computed<AnchorRates>(() => ({ exPerDiv: this.ctx()?.exPerDiv, chaosPerDiv: this.ctx()?.chaosPerDiv }));
  readonly defaults = computed<Rules | null>(() => this.ctx()?.defaults ?? null);
  /** Rules that differ from the defaults (for the "changed" marks and reset). */
  readonly changedRules = computed(() => {
    const r = this.rules(), d = this.defaults();
    return r && d ? RULES.filter((x) => Math.abs(r[x.key] - d[x.key]) > 1e-9).map((x) => x.key) : [];
  });
  readonly customSpan = computed(() => this.from() !== null || this.to() !== null);

  /** Links that should keep the picked league and span (shareable URLs). */
  readonly q = computed(() => {
    const q: Record<string, number> = {};
    for (const k of ['league', 'from', 'to'] as const) if (this.query()[k] !== undefined) q[k] = this.query()[k];
    return q;
  });

  constructor() {
    const rates = inject(RatesService);
    effect(() => rates.rates.set(this.rates()));
    this.api.extraQuery = () => untracked(this.query);
    // A shared link wins: adopt league/from/to from the URL whenever they are there.
    this.adoptUrl();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => this.adoptUrl());
    effect(() => this.doc.documentElement.toggleAttribute('data-help-off', !this.helpOn()));
  }

  setLeague(id: number | null): void { this.league.set(id); this.write(KEY.league, id); this.syncUrl(); }

  setSpan(from: number | null, to: number | null): void {
    this.from.set(from); this.to.set(to);
    this.write(KEY.from, from); this.write(KEY.to, to);
    this.syncUrl();
  }

  setMode(m: ViewMode): void { this.mode.set(m); this.write(KEY.mode, m); }
  toggleMode(): void { this.setMode(this.focus() ? 'full' : 'focus'); }
  toggleHelp(): void { const v = !this.helpOn(); this.helpOn.set(v); this.write(KEY.help, v ? '1' : '0'); }

  /** Changes rules: into the profile when signed in (one set everywhere, Telegram included), else this browser. */
  async setRules(patch: Partial<Rules> | null): Promise<void> {
    const ctx = this.ctx();
    if (this.auth.signedIn() && ctx) {
      const d = ctx.defaults, cur = ctx.thresholds;
      const next = patch === null ? d : { ...cur, ...patch };
      const p = ctx.profile;
      await this.api.saveProfile({
        ...p, lootMinEx: patch === null ? p.lootMinEx : next.minSellEx,
        rules: { minLeagues: next.minLeagues, minAgree: next.minAgree, holdMove: next.holdMove, fallMove: next.fallMove, minVolDiv: next.minVolDiv },
      });
      this.rev.update((v) => v + 1);
      return;
    }
    const v = patch === null ? null : { ...(this.localRules() ?? {}), ...patch };
    this.localRules.set(v);
    this.write(KEY.rules, v === null ? null : JSON.stringify(v));
  }

  /** Something else changed the profile (Settings): reload everything that depends on it. */
  profileChanged(): void { this.rev.update((v) => v + 1); }

  private adoptUrl(): void {
    const qp = this.router.parseUrl(this.router.url).queryParamMap;
    const l = num(qp.get('league')), f = num(qp.get('from')), t = num(qp.get('to'));
    if (l !== null && l !== this.league()) { this.league.set(l); this.write(KEY.league, l); }
    if ((f !== null || t !== null) && (f !== this.from() || t !== this.to())) this.setSpanSilently(f, t);
  }

  private setSpanSilently(f: number | null, t: number | null): void {
    this.from.set(f); this.to.set(t); this.write(KEY.from, f); this.write(KEY.to, t);
  }

  private syncUrl(): void {
    void this.router.navigate([], {
      queryParams: { league: this.league(), from: this.from(), to: this.to() },
      queryParamsHandling: 'merge', replaceUrl: true,
    });
  }

  private store(): Storage | null {
    try { return this.doc.defaultView?.localStorage ?? null; } catch { return null; }
  }
  private read(k: string): string | null {
    try { return this.store()?.getItem(k) ?? null; } catch { return null; }
  }
  private write(k: string, v: string | number | null): void {
    try { if (v === null) this.store()?.removeItem(k); else this.store()?.setItem(k, String(v)); } catch { /* storage blocked */ }
  }
}

function num(v: string | null): number | null {
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function parse(v: string | null): Partial<Rules> | null {
  try {
    const o = JSON.parse(v ?? 'null') as unknown;
    return o && typeof o === 'object' ? (o as Partial<Rules>) : null;
  } catch { return null; }
}
