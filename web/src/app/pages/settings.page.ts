import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../api/api.service';
import type { MilestoneDto, Objective, ProfileDto, RulesDto } from '../api/types';
import { TZ, fmtTime } from '../core/format';
import { LeagueService } from '../core/league.service';
import { RULES, ViewService, ruleText } from '../core/view.service';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { LoadStateComponent } from '../shared/load-state.component';
import { AccountSection, PushSection, TelegramSection } from './account.sections';
import { dict } from '../core/i18n';
import { IN_DIV, U } from '../core/unit';

const OBJECTIVES: readonly { value: Objective; label: string; help: string }[] = dict<readonly { value: Objective; label: string; help: string }[]>({
  en: [
    { value: 'accumulate', label: 'accumulate', help: 'grow your wealth in {U1} Orbs: sell what is likely to fall, buy what is likely to rise' },
    { value: 'preserve', label: 'preserve', help: 'keep what you have: only conversions and sells that protect value, no speculative buys' },
    { value: 'burn', label: 'burn', help: 'spend freely on your character: no trading suggestions at all' },
  ],
  ru: [
    { value: 'accumulate', label: 'накопление', help: 'растить капитал в {U1} Orb: продавать то, что скорее упадёт, покупать то, что скорее вырастет' },
    { value: 'preserve', label: 'сохранение', help: 'сберечь то, что есть: только обмены и продажи, защищающие стоимость, без спекулятивных покупок' },
    { value: 'burn', label: 'трата', help: 'свободно тратить на персонажа: никаких торговых советов' },
  ],
});

const T = dict({
  en: {
    title: 'Settings',
    sub: 'what every advice screen reads: which league, how far ahead to look, and what you want',
    league: 'League',
    automatic: 'automatic',
    notInData: '(not in the data)',
    kinds: { challenge: 'challenge', event: 'event', standard: 'standard', ea: 'ea', private: 'private' } as Record<string, string>,
    leagueHelp: 'Your default league: the context bar\'s "Auto" follows it on every page (and the Telegram bot uses it). Automatic follows the newest softcore challenge league, or the planned league below once it appears in the data. Pick one to pin the advice to it; the context bar can still show another league for a while without changing this.',
    plannedName: 'Planned league name',
    plannedNamePh: 'e.g. PoE2 1.0',
    plannedNameHelp: 'Shown until the planned league shows up in the exchange data.',
    plannedStart: 'Planned start',
    clear: 'clear',
    startHelp: (tz: string) => `Before this time the advice is the launch playbook and league day counts down to it. Times are ${tz} (UTC+4).`,
    plan: 'Your plan',
    milestones: 'Milestones',
    msLabelPh: 'label',
    msLabelAria: 'Milestone label',
    day: 'day',
    msDayAria: 'Milestone day',
    removeTip: 'Remove milestone',
    remove: 'remove',
    noMilestones: 'no milestones',
    addMilestone: 'add milestone',
    msHelp: 'Points in your play, in league days ("Campaign done" by day 10). Horizon: advice looks ahead to the next milestone, your stop day, or the league end, whichever comes first.',
    stopDay: 'Stop day',
    stopHelp: 'League day you expect to stop playing (empty = no end). Nothing is suggested to hold past it.',
    objective: 'Objective',
    burnNote: 'Burn disables trading advice: the Today page shows no buy, sell or convert suggestions while it is on.',
    level: 'Character level',
    levelHelp: 'Filters loot advice to drops you can meet at your level (empty = show everything).',
    actions: 'Actions per session',
    actionsHelp: 'The most trades the Today page asks for at once (1–10).',
    reserve: 'Exalted reserve',
    reserveHelp: 'Exalted Orbs kept for small trades and crafting; never suggested for conversion.',
    sellBar: 'Sell bar (Ex)',
    sellBarHelp: 'The one sell bar of the site: a drop is worth selling to players when it is worth at least this many Exalted Orbs. Decide vendors what is below it, Loot lists what is above it, the loot filter highlights from it.',
    rules: 'Rules',
    rulesHelp: 'The thresholds every verdict, list and Focus filter uses: one set for the whole site, Today and the Telegram bot. The context bar\'s "Rules" edits the same values.',
    divPerDay: (u: string) => `${u}/day`,
    leaguesUnit: 'leagues',
    dflt: 'default',
    saving: 'saving…',
    save: 'Save',
    discard: 'Discard changes',
    saved: 'Saved.',
    seeToday: 'See Today',
    lastSaved: (t: string) => `last saved ${t}`,
  },
  ru: {
    title: 'Настройки',
    sub: 'что читает каждый экран советов: какая лига, на сколько вперёд смотреть и чего вы хотите',
    league: 'Лига',
    automatic: 'автоматически',
    notInData: '(нет в данных)',
    kinds: { challenge: 'временная', event: 'событие', standard: 'постоянная', ea: 'ранний доступ', private: 'приватная' },
    leagueHelp: 'Ваша лига по умолчанию: «Авто» в панели контекста следует за ней на каждой странице (и Telegram-бот тоже её использует). «Автоматически» — самая новая софткор временная лига или запланированная лига ниже, как только она появится в данных. Выберите лигу, чтобы закрепить советы за ней; панель контекста всё равно может временно показать другую лигу, не меняя этого.',
    plannedName: 'Название запланированной лиги',
    plannedNamePh: 'напр. PoE2 1.0',
    plannedNameHelp: 'Показывается, пока запланированная лига не появится в данных биржи.',
    plannedStart: 'Запланированный старт',
    clear: 'очистить',
    startHelp: (tz) => `До этого времени советы — стартовый план, а день лиги отсчитывает время до старта. Время — ${tz} (UTC+4).`,
    plan: 'Ваш план',
    milestones: 'Этапы',
    msLabelPh: 'название',
    msLabelAria: 'Название этапа',
    day: 'день',
    msDayAria: 'День этапа',
    removeTip: 'Удалить этап',
    remove: 'удалить',
    noMilestones: 'этапов нет',
    addMilestone: 'добавить этап',
    msHelp: 'Точки вашей игры в днях лиги («Кампания пройдена» к 10-му дню). Горизонт: советы смотрят вперёд до следующего этапа, дня остановки или конца лиги — что наступит раньше.',
    stopDay: 'День остановки',
    stopHelp: 'День лиги, когда вы планируете перестать играть (пусто = без конца). Держать что-либо дольше него не предлагается.',
    objective: 'Цель',
    burnNote: 'Трата отключает торговые советы: пока она включена, на странице «Сегодня» нет предложений купить, продать или обменять.',
    level: 'Уровень персонажа',
    levelHelp: 'Оставляет в советах по добыче только дроп, требования которого вы можете выполнить на своём уровне (пусто = показывать всё).',
    actions: 'Действий за сессию',
    actionsHelp: 'Сколько сделок максимум страница «Сегодня» предлагает за раз (1–10).',
    reserve: 'Запас Exalted',
    reserveHelp: 'Exalted Orb, оставляемые для мелких сделок и крафта; их никогда не предлагается обменивать.',
    sellBar: 'Порог продажи (Ex)',
    sellBarHelp: 'Единый порог продажи на сайте: дроп стоит продавать игрокам, если он стоит не меньше стольких Exalted Orb. «Решить» отправляет торговцу то, что ниже, «Добыча» выставляет то, что выше, фильтр добычи подсвечивает от него.',
    rules: 'Правила',
    rulesHelp: 'Пороги, которые используют все вердикты, списки и фильтр «Фокус»: один набор на весь сайт, «Сегодня» и Telegram-бот. «Правила» в панели контекста меняют те же значения.',
    divPerDay: (u) => `${u}/день`,
    leaguesUnit: 'лиг',
    dflt: 'по умолчанию',
    saving: 'сохранение…',
    save: 'Сохранить',
    discard: 'Отменить изменения',
    saved: 'Сохранено.',
    seeToday: 'Открыть «Сегодня»',
    lastSaved: (t) => `сохранено ${t}`,
  },
});

@Component({
  selector: 'app-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LoadStateComponent, AccountSection, TelegramSection, PushSection, PageHelpComponent, TermDirective],
  styles: `
    .form { display: grid; grid-template-columns: minmax(160px, 220px) minmax(0, 1fr); gap: 12px 18px; align-items: start; }
    .form > label { color: var(--muted); padding-top: 4px; }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field .help { font-size: .75rem; color: var(--muted); max-width: 70ch; }
    .field input[type='text'] { width: 320px; max-width: 100%; }
    .ms { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
    .ms input[type='text'] { width: 240px; }
    .actions { display: flex; gap: 12px; align-items: center; margin-top: 14px; }
    .actions button.primary { border-color: var(--accent); color: var(--accent); }
    .ok { color: var(--up); }
    .err { color: var(--down); }
    .burn { margin: 4px 0 0; }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub }}</span>
    </div>
    <app-page-help key="settings" />

    <app-load-state [res]="profile"><ng-template>
      @if (draft(); as d) {
        <section class="panel" data-help="settings.league">
          <h2>{{ t.league }}</h2>
          <div class="form">
            <label for="league">{{ t.league }}</label>
            <div class="field">
              <select id="league" (change)="set('league', val($event) || null)">
                <option value="" [selected]="!d.league">{{ t.automatic }}</option>
                @for (l of leagues.list(); track l.id) {
                  <option [value]="l.name" [selected]="d.league === l.name">{{ l.name }} ({{ t.kinds[l.kind] ?? l.kind }}{{ l.hardcore ? ', HC' : '' }})</option>
                }
                @if (d.league && !knownLeague()) { <option [value]="d.league" selected>{{ d.league }} {{ t.notInData }}</option> }
              </select>
              <span class="help">{{ t.leagueHelp }}</span>
            </div>

            <label for="pname" appTerm="plannedLeague">{{ t.plannedName }}</label>
            <div class="field">
              <input id="pname" type="text" [value]="d.plannedLeagueName ?? ''" (input)="set('plannedLeagueName', val($event) || null)"
                [placeholder]="t.plannedNamePh" />
              <span class="help">{{ t.plannedNameHelp }}</span>
            </div>

            <label for="pstart" appTerm="plannedStart">{{ t.plannedStart }}</label>
            <div class="field" data-help="settings.start">
              <div>
                <input id="pstart" type="datetime-local" [value]="startInput()" (change)="setStart(val($event))" />
                <span class="muted mono"> {{ tz }}</span>
                @if (d.plannedStart !== null) { <button type="button" (click)="set('plannedStart', null)">{{ t.clear }}</button> }
              </div>
              <span class="help">{{ t.startHelp(tz) }}</span>
            </div>
          </div>
        </section>

        <section class="panel">
          <h2 appTerm="horizon">{{ t.plan }}</h2>
          <div class="form">
            <label appTerm="milestone">{{ t.milestones }}</label>
            <div class="field" data-help="settings.milestones">
              @for (m of d.milestones; track $index; let i = $index) {
                <div class="ms">
                  <input type="text" [value]="m.label" (input)="setMilestone(i, { label: val($event) })" [placeholder]="t.msLabelPh" [attr.aria-label]="t.msLabelAria" />
                  <span class="muted">{{ t.day }}</span>
                  <input type="number" min="0" max="1000" step="1" [value]="m.day" (input)="setMilestone(i, { day: intv($event) ?? 0 })" [attr.aria-label]="t.msDayAria" />
                  <button type="button" (click)="removeMilestone(i)" [title]="t.removeTip">{{ t.remove }}</button>
                </div>
              } @empty { <span class="muted">{{ t.noMilestones }}</span> }
              <div><button type="button" (click)="addMilestone()">{{ t.addMilestone }}</button></div>
              <span class="help">{{ t.msHelp }}</span>
            </div>

            <label for="stop" appTerm="stopDay">{{ t.stopDay }}</label>
            <div class="field" data-help="settings.stop">
              <input id="stop" type="number" min="1" max="1000" step="1" [value]="d.stopDay ?? ''" (input)="set('stopDay', intv($event))" />
              <span class="help">{{ t.stopHelp }}</span>
            </div>

            <label appTerm="objective">{{ t.objective }}</label>
            <div class="field" data-help="settings.objective">
              <div class="seg">
                @for (o of objectives; track o.value) {
                  <button type="button" [class.on]="d.objective === o.value" (click)="set('objective', o.value)">{{ o.label }}</button>
                }
              </div>
              <span class="help">{{ objectiveHelp() }}</span>
              @if (d.objective === 'burn') {
                <div class="note burn">{{ t.burnNote }}</div>
              }
            </div>

            <label for="lvl" appTerm="characterLevel">{{ t.level }}</label>
            <div class="field" data-help="settings.level">
              <input id="lvl" type="number" min="1" max="100" step="1" [value]="d.characterLevel ?? ''" (input)="set('characterLevel', intv($event))" />
              <span class="help">{{ t.levelHelp }}</span>
            </div>

            <label for="aps" appTerm="actionsPerSession">{{ t.actions }}</label>
            <div class="field" data-help="settings.actions">
              <input id="aps" type="number" min="1" max="10" step="1" [value]="d.actionsPerSession" (input)="set('actionsPerSession', intv($event) ?? 0)" />
              <span class="help">{{ t.actionsHelp }}</span>
            </div>

            <label for="exr" appTerm="exReserve">{{ t.reserve }}</label>
            <div class="field" data-help="settings.reserve">
              <input id="exr" type="number" min="0" step="1" [value]="d.exReserve" (input)="set('exReserve', numv($event) ?? 0)" />
              <span class="help">{{ t.reserveHelp }}</span>
            </div>

            <label for="loot" appTerm="sellBar">{{ t.sellBar }}</label>
            <div class="field" data-help="settings.loot">
              <input id="loot" type="number" min="0" step="1" [value]="d.lootMinEx" (input)="set('lootMinEx', numv($event) ?? 0)" />
              <span class="help">{{ t.sellBarHelp }}</span>
            </div>
          </div>

          <h3 data-help="settings.rules">{{ t.rules }}</h3>
          <p class="muted">{{ t.rulesHelp }}</p>
          <div class="form">
            @for (r of ruleFields; track r.key) {
              <label [for]="'rule-' + r.key" [appTerm]="r.term">{{ r.label }}</label>
              <div class="field">
                <div>
                  <input [id]="'rule-' + r.key" type="number" [min]="r.pct ? r.min * 100 : r.min" [max]="r.pct ? r.max * 100 : r.key === 'minVolDiv' ? r.max * view.perDiv() : r.max"
                    [step]="r.pct ? r.step * 100 : r.step" [value]="ruleInput(r.key)" (input)="setRule(r.key, $event)" />
                  <span class="muted"> {{ r.pct ? '%' : r.key === 'minVolDiv' ? t.divPerDay(volUnit()) : t.leaguesUnit }} · {{ t.dflt }} {{ text(r.key, defaults[r.key], volUnit() === unit ? view.perDiv() : undefined) }}</span>
                </div>
                <span class="help">{{ r.tip }}</span>
              </div>
            }
          </div>

          <div class="actions" data-help="settings.save">
            <button type="button" class="primary" [disabled]="saving() || !dirty()" (click)="save()">{{ saving() ? t.saving : t.save }}</button>
            <button type="button" [disabled]="saving() || !dirty()" (click)="reset()">{{ t.discard }}</button>
            @if (error(); as e) { <span class="err">{{ e }}</span> }
            @else if (saved()) { <span class="ok">{{ t.saved }} <a routerLink="/">{{ t.seeToday }}</a></span> }
            @else if (d.updatedAt) { <span class="muted">{{ t.lastSaved(time(d.updatedAt)) }}</span> }
          </div>
        </section>
      }
    </ng-template></app-load-state>

    <app-telegram-section />
    <app-push-section />
    <app-account-section />
  `,
})
export class SettingsPage {
  private readonly api = inject(ApiService);
  protected readonly leagues = inject(LeagueService);
  protected readonly t = T;
  protected readonly tz = TZ;
  protected readonly objectives = OBJECTIVES;
  protected readonly time = (t: number) => fmtTime(t);

  protected readonly profile = resource({ loader: ({ abortSignal }) => this.api.profile(abortSignal) });
  protected readonly view = inject(ViewService);
  protected readonly text = ruleText;
  /** The rule fields (the sell bar has its own field above). Shares in the API are fractions; the inputs show percent. */
  protected readonly ruleFields = RULES.filter((r) => r.key !== 'minSellEx').map((r) => ({ ...r, key: r.key as keyof RulesDto,
    pct: r.key === 'minAgree' || r.key === 'holdMove' || r.key === 'fallMove' }));
  protected readonly defaults: RulesDto = { minLeagues: 3, minAgree: 0.6, holdMove: 0.15, fallMove: 0.15, minVolDiv: 20 };
  private rules(): RulesDto { return this.draft()?.rules ?? this.view.defaults() ?? this.defaults; }
  protected readonly unit = U;
  /** The liquidity line is stored in Div; shown and typed in the site's unit once today's rate is known. */
  protected readonly volUnit = computed(() => (!IN_DIV && this.view.perDiv() === 1 ? 'Div' : U));
  protected ruleInput(key: keyof RulesDto): number {
    const v = this.rules()[key];
    return key === 'minAgree' || key === 'holdMove' || key === 'fallMove' ? Math.round(v * 100) : key === 'minVolDiv' && !IN_DIV ? Math.round(v * this.view.perDiv()) : v;
  }
  protected setRule(key: keyof RulesDto, e: Event): void {
    const n = this.numv(e);
    if (n === null || n < 0) return;
    const v = key === 'minAgree' || key === 'holdMove' || key === 'fallMove' ? n / 100 : key === 'minLeagues' ? Math.max(1, Math.trunc(n)) : key === 'minVolDiv' ? n / this.view.perDiv() : n;
    this.set('rules', { ...this.rules(), [key]: v });
  }
  private readonly loaded = computed(() => (this.profile.hasValue() ? this.profile.value() : null));
  protected readonly draft = linkedSignal<ProfileDto | null>(() => {
    const p = this.loaded();
    return p ? { ...p, milestones: p.milestones.map((m) => ({ ...m })) } : null;
  });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal(false);

  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.loaded()));
  protected readonly startInput = computed(() => toTbilisiInput(this.draft()?.plannedStart ?? null));
  protected readonly knownLeague = computed(() => this.leagues.list().some((l) => l.name === this.draft()?.league));
  protected readonly objectiveHelp = computed(() => OBJECTIVES.find((o) => o.value === this.draft()?.objective)?.help ?? '');

  protected set<K extends keyof ProfileDto>(key: K, value: ProfileDto[K]): void {
    this.draft.update((d) => (d ? { ...d, [key]: value } : d));
    this.saved.set(false);
    this.error.set(null);
  }
  protected setStart(s: string): void {
    this.set('plannedStart', fromTbilisiInput(s));
  }
  protected setMilestone(i: number, patch: Partial<MilestoneDto>): void {
    const ms = (this.draft()?.milestones ?? []).map((m, j) => (j === i ? { ...m, ...patch } : m));
    this.set('milestones', ms);
  }
  protected addMilestone(): void {
    const ms = this.draft()?.milestones ?? [];
    const last = ms.reduce((a, m) => Math.max(a, m.day), 0);
    this.set('milestones', [...ms, { label: '', day: last + 7 }]);
  }
  protected removeMilestone(i: number): void {
    this.set('milestones', (this.draft()?.milestones ?? []).filter((_, j) => j !== i));
  }
  protected reset(): void {
    const p = this.loaded();
    this.draft.set(p ? { ...p, milestones: p.milestones.map((m) => ({ ...m })) } : null);
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    if (!d) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const saved = await this.api.saveProfile(d);
      this.profile.set(saved);
      this.saved.set(true);
      // League, horizon, sell bar and rules feed every page: reload them all.
      this.view.profileChanged();
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.detail || e.message : String(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected intv(e: Event): number | null { return parseIntOrNull(this.val(e)); }
  protected numv(e: Event): number | null {
    const s = this.val(e).trim();
    const n = Number(s);
    return s === '' || !Number.isFinite(n) ? null : n;
  }
}

/** "" -> null, "12" -> 12, "12.7" -> 12 (truncated), "abc" -> null. */
export function parseIntOrNull(s: string): number | null {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Wall-clock fields of a unix time in `tz`, re-read as if they were UTC: that minus the real time is the zone offset. */
function zoneOffsetSec(unix: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(unix * 1000)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p['year'], +p['month'] - 1, +p['day'], +p['hour'], +p['minute'], +p['second']) / 1000;
  return asUtc - unix;
}

/** Unix seconds (UTC) -> "2026-12-11T23:00" for a datetime-local input, in Asia/Tbilisi. null -> "". */
export function toTbilisiInput(unix: number | null): string {
  if (unix === null || !Number.isFinite(unix)) return '';
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(unix * 1000)).map((x) => [x.type, x.value]));
  return `${p['year']}-${p['month']}-${p['day']}T${p['hour']}:${p['minute']}`;
}

/** "2026-12-11T23:00" (Asia/Tbilisi wall clock) -> unix seconds UTC. Blank or malformed -> null. */
export function fromTbilisiInput(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) / 1000;
  // Two passes settle the offset even across a (hypothetical) DST change; Tbilisi is fixed UTC+4 today.
  let t = wall - zoneOffsetSec(wall);
  t = wall - zoneOffsetSec(t);
  return t;
}
