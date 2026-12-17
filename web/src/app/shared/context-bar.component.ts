import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { LeagueService } from '../core/league.service';
import { RULES, RuleKey, ViewService, ruleText } from '../core/view.service';
import { TermDirective } from '../help/tip';
import { dict } from '../core/i18n';
import { UNIT, UNIT_PICKED, type UnitCode, markUnitSent, parseUnit, setUnit, unitSent } from '../core/unit';
import { ApiService } from '../api/api.service';

const T = dict({
  en: {
    barLabel: 'What every page shows',
    leagueTip: 'The league every page shows and advises on. Automatic follows your league from Settings (before 1.0 starts: the planned 1.0 league, priced from the current one).',
    league: 'League',
    auto: 'Auto',
    ended: ' (ended)',
    backAuto: 'Back to automatic',
    spanTip: 'The stretch of league age every number measures: past leagues\' move from the first phase to the second. Default: now → the phase of your horizon (next milestone, stop day or league end).',
    span: 'Span',
    from: 'From',
    to: 'To',
    now: 'now',
    horizon: (h: string) => `horizon: ${h}`,
    yourHorizon: 'your horizon',
    nextPhase: 'next phase',
    backSpan: 'Back to now → your horizon',
    rules: 'Rules',
    rulesTip: 'The thresholds every verdict, list and Focus filter uses: one set for the whole site',
    rulesSummary: (sell: number, lg: number, agree: string, move: string, vol: number) => `sell ${sell} Ex · ${lg} lg · ${agree} agree · ±${move} · ${vol} {U}/d`,
    modeTip: 'Full: every column and every row. Focus: only the columns you picked per table, and rows below the rules (too few leagues, too thin a market) hidden.',
    unit: 'Count in',
    unitTip: 'What every price, move and verdict is measured in. Ex: for the campaign, when you do not own a Divine yet. Chaos: to see everything against the Chaos Orb, which many trades go through. Switching reloads the page.',
    exWarn: 'Ex usually loses value',
    exWarnTip: 'Everything is compared with keeping Exalts, and Exalts usually lose value as a league ages, so more items read "keep" or "buy" than in Div. Switch to Div once you own a few Divines.',
    chaosWarn: 'Chaos swings a lot',
    chaosWarnTip: 'Everything is compared with keeping Chaos Orbs. Their price moves much more than the Divine\'s from day to day (often 20–40% in a day early in a league), so verdicts here change more often than in Div or Ex.',
    dataShown: 'Data shown',
    full: 'Full data',
    focus: 'Focus',
    helpTip: 'Show or hide the guide at the top of every page (press ? on any page for its tour)',
    guidesOn: '? Guides on',
    guidesOff: '? Guides off',
    defaultIs: (v: string) => `\u00a0· default ${v}`,
    reset: 'Reset to defaults',
    savedProfile: 'Saved to your profile: every page, Today and the Telegram bot use them.',
    savedBrowser: 'Kept in this browser. Sign in to keep them with your profile.',
    sellBarAlso: 'The sell bar is also in',
    settings: 'Settings',
    saving: 'saving…',
    close: 'Close',
  },
  ru: {
    barLabel: 'Что показывает каждая страница',
    leagueTip: 'Лига, которую показывает и по которой советует каждая страница. «Авто» следует за вашей лигой из настроек (до старта 1.0: запланированная лига 1.0 с ценами текущей).',
    league: 'Лига',
    auto: 'Авто',
    ended: ' (завершена)',
    backAuto: 'Вернуть автоматический выбор',
    spanTip: 'Отрезок возраста лиги, который измеряет каждое число: движение в прошлых лигах от первой фазы ко второй. По умолчанию: сейчас → фаза вашего горизонта (следующий этап, день остановки или конец лиги).',
    span: 'Период',
    from: 'От',
    to: 'До',
    now: 'сейчас',
    horizon: (h) => `горизонт: ${h}`,
    yourHorizon: 'ваш горизонт',
    nextPhase: 'следующая фаза',
    backSpan: 'Вернуть: сейчас → ваш горизонт',
    rules: 'Правила',
    rulesTip: 'Пороги, которые используют все вердикты, списки и фильтр «Фокус»: один набор на весь сайт',
    rulesSummary: (sell, lg, agree, move, vol) => `продажа ${sell} Ex · ${lg} лиг · ${agree} согласны · ±${move} · ${vol} {U}/д`,
    modeTip: '«Все данные»: все столбцы и все строки. «Фокус»: только выбранные вами столбцы каждой таблицы, а строки ниже правил (мало лиг, слишком тонкий рынок) скрыты.',
    unit: 'Считать в',
    unitTip: 'В чём измеряются все цены, движения и вердикты. Ex — для кампании, пока у вас нет ни одного Divine. Chaos — чтобы видеть всё относительно Chaos Orb, через который идёт много сделок. При переключении страница перезагрузится.',
    exWarn: 'Ex обычно дешевеет',
    exWarnTip: 'Всё сравнивается с хранением Exalted, а Exalted по ходу лиги обычно дешевеет, поэтому «держать» и «купить» встречаются чаще, чем в Div. Переключитесь на Div, когда появится несколько Divine.',
    chaosWarn: 'Chaos сильно скачет',
    chaosWarnTip: 'Всё сравнивается с хранением Chaos Orb. Его цена день ото дня меняется гораздо сильнее, чем у Divine (в начале лиги часто на 20–40% за день), поэтому вердикты здесь меняются чаще, чем в Div или Ex.',
    dataShown: 'Показ данных',
    full: 'Все данные',
    focus: 'Фокус',
    helpTip: 'Показать или скрыть руководство вверху каждой страницы (нажмите ? на любой странице для экскурсии)',
    guidesOn: '? Руководства вкл.',
    guidesOff: '? Руководства выкл.',
    defaultIs: (v) => `\u00a0· по умолчанию ${v}`,
    reset: 'Сбросить к умолчаниям',
    savedProfile: 'Сохранено в профиле: их используют все страницы, «Сегодня» и Telegram-бот.',
    savedBrowser: 'Хранится в этом браузере. Войдите, чтобы сохранить их в профиле.',
    sellBarAlso: 'Порог продажи есть также в',
    settings: 'Настройках',
    saving: 'сохранение…',
    close: 'Закрыть',
  },
});

/**
 * The context bar under the header: one place that sets what every page shows. League (automatic = your league), span
 * (from → to, by default now → your horizon), the rules (sell bar, leagues needed, agreement, rise, fall, liquidity),
 * Full or Focus mode, and the page guides on or off. Every API call carries it (ViewService).
 */
@Component({
  selector: 'app-context-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TermDirective],
  host: { '(document:click)': 'outside($event)' },
  styles: `
    :host { display: block; position: relative; z-index: 20; background: var(--panel-2); border-bottom: 1px solid var(--border); }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 5px 16px; font-size: .75rem; }
    .grp { display: inline-flex; align-items: center; gap: 6px; }
    .k { color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-size: .625rem; }
    select { font-size: .75rem; padding: 1px 4px; max-width: 230px; }
    .span-lbl { font-family: var(--mono); color: var(--heading); }
    .pin { color: var(--accent); }
    .warn { color: var(--warn); }
    .x { border: 0; background: none; color: var(--muted); cursor: pointer; padding: 0 2px; font-size: .8125rem; }
    .x:hover { color: var(--accent); }
    .rules-btn { font: .75rem var(--mono); padding: 2px 9px; }
    .rules-btn.changed { border-color: var(--accent); color: var(--accent); }
    .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 4px; overflow: hidden; }
    .seg button { border: 0; border-radius: 0; font-size: .75rem; padding: 2px 10px; background: var(--panel); color: var(--muted); }
    .seg button.on { background: var(--seg-on); color: var(--heading); font-weight: 600; }
    .help-btn { font-size: .75rem; padding: 2px 10px; border-color: var(--help-border); color: var(--help-accent); background: var(--help-bg); }
    .help-btn.off { color: var(--muted); background: var(--panel); border-color: var(--border); }
    .spacer { flex: 1; }
    .pop { position: absolute; left: 16px; right: 16px; top: 100%; background: var(--panel); border: 1px solid var(--border); border-top: 2px solid var(--accent);
      box-shadow: 0 8px 22px var(--shadow); padding: 10px 14px 12px; }
    .pop .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px 22px; }
    .pop label { display: flex; flex-direction: column; gap: 2px; font-size: .75rem; color: var(--muted); }
    .pop .val { color: var(--heading); font-family: var(--mono); }
    .pop .changed .val { color: var(--accent); }
    .pop input[type=range] { width: 100%; }
    .pop .foot { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-top: 8px; font-size: .75rem; color: var(--muted); }
    @media (max-width: 760px) { .bar { padding: 5px 8px; } }
  `,
  template: `
    @let c = view.ctx();
    <div class="bar" role="toolbar" [attr.aria-label]="t.barLabel">
      <span class="grp" [title]="t.leagueTip">
        <span class="k">{{ t.league }}</span>
        <select (change)="onLeague($event)" [attr.aria-label]="t.league">
          <option value="" [selected]="view.league() === null">{{ t.auto }} · {{ c?.leagueName ?? '…' }}{{ c?.pending ? ' (' + c?.phaseLabel + ')' : '' }}</option>
          @for (l of leagues.list(); track l.id) {
            <option [value]="l.id" [selected]="l.id === view.league()">{{ l.name }}{{ l.hardcore && !l.name.includes('Hardcore') ? ' (HC)' : '' }}{{ l.active ? '' : t.ended }}</option>
          }
        </select>
        @if (view.league() !== null) { <button type="button" class="x" (click)="view.setLeague(null)" [title]="t.backAuto">×</button> }
      </span>

      <span class="grp" [title]="t.spanTip">
        <span class="k" appTerm="phase">{{ t.span }}</span>
        <select (change)="onFrom($event)" [attr.aria-label]="t.from">
          <option value="" [selected]="view.from() === null">{{ t.now }}{{ c ? ' (' + phase(c.fromPhase) + ')' : '' }}</option>
          @for (p of c?.phases ?? []; track p.index) { <option [value]="p.index" [selected]="p.index === view.from()">{{ p.label }}</option> }
        </select>
        →
        <select (change)="onTo($event)" [attr.aria-label]="t.to">
          <option value="" [selected]="view.to() === null" [title]="c?.horizon ?? ''">{{ view.from() === null ? (c?.horizon ? t.horizon(c!.horizon) : t.yourHorizon) : t.nextPhase }}{{ c?.toPhase != null && view.to() === null ? ' → ' + phase(c!.toPhase!) : '' }}</option>
          @for (p of c?.phases ?? []; track p.index) {
            <option [value]="p.index" [selected]="p.index === view.to()" [disabled]="p.index <= (view.from() ?? c?.fromPhase ?? -1)">{{ p.label }}</option>
          }
        </select>
        @if (view.customSpan()) { <button type="button" class="x" (click)="view.setSpan(null, null)" [title]="t.backSpan">×</button> }
      </span>

      <span class="grp">
        <span class="k">{{ t.rules }}</span>
        <button type="button" class="rules-btn" [class.changed]="view.changedRules().length > 0" (click)="rulesOpen.set(!rulesOpen())"
          [attr.aria-expanded]="rulesOpen()" [title]="t.rulesTip">
          @if (view.rules(); as r) { {{ t.rulesSummary(r.minSellEx, r.minLeagues, pct(r.minAgree), pct(r.holdMove), view.minVol()) }} }
          @else { … } ▾</button>
      </span>

      <span class="spacer"></span>

      <span class="grp" [title]="t.unitTip" data-help="context.unit">
        <span class="k" appTerm="unit">{{ t.unit }}</span>
        <span class="seg" role="group" [attr.aria-label]="t.unit">
          <button type="button" [class.on]="unit === 'div'" [attr.aria-pressed]="unit === 'div'" (click)="pickUnit('div')">Div</button>
          <button type="button" [class.on]="unit === 'ex'" [attr.aria-pressed]="unit === 'ex'" (click)="pickUnit('ex')">Ex</button>
          <button type="button" [class.on]="unit === 'chaos'" [attr.aria-pressed]="unit === 'chaos'" (click)="pickUnit('chaos')">Chaos</button>
        </span>
        @if (unit === 'ex') { <span class="warn" [title]="t.exWarnTip">{{ t.exWarn }}</span> }
        @if (unit === 'chaos') { <span class="warn" [title]="t.chaosWarnTip">{{ t.chaosWarn }}</span> }
      </span>

      <span class="grp" [title]="t.modeTip">
        <span class="seg" role="group" [attr.aria-label]="t.dataShown">
          <button type="button" [class.on]="!view.focus()" (click)="view.setMode('full')">{{ t.full }}</button>
          <button type="button" [class.on]="view.focus()" (click)="view.setMode('focus')">{{ t.focus }}</button>
        </span>
      </span>
      <button type="button" class="help-btn" [class.off]="!view.helpOn()" (click)="view.toggleHelp()" [attr.aria-pressed]="view.helpOn()"
        [title]="t.helpTip">
        {{ view.helpOn() ? t.guidesOn : t.guidesOff }}</button>
    </div>

    @if (rulesOpen()) {
      <div class="pop" role="dialog" [attr.aria-label]="t.rules">
        @if (view.rules(); as r) {
          <div class="grid">
            @for (t of rules; track t.key) {
              @let v = draft()[t.key] ?? r[t.key];
              <label [title]="t.tip" [class.changed]="view.defaults() && v !== view.defaults()![t.key]">
                <span><span [appTerm]="t.term">{{ t.label }}</span>: <span class="val">{{ text(t.key, v) }}</span>
                  @if (view.defaults(); as d) { <span class="muted">{{ tx.defaultIs(text(t.key, d[t.key])) }}</span> }</span>
                <input type="range" [min]="t.min" [max]="t.max" [step]="t.step" [value]="v" [attr.aria-label]="t.label"
                  (input)="drag(t.key, $event)" (change)="commit(t.key, $event)" />
              </label>
            }
          </div>
          <div class="foot">
            <button type="button" (click)="reset()" [disabled]="view.changedRules().length === 0">{{ tx.reset }}</button>
            <span>{{ auth.signedIn() ? tx.savedProfile : tx.savedBrowser }}
              {{ tx.sellBarAlso }} <a routerLink="/settings" (click)="rulesOpen.set(false)">{{ tx.settings }}</a>.</span>
            @if (busy()) { <span>{{ tx.saving }}</span> }
            <span class="spacer"></span>
            <button type="button" (click)="rulesOpen.set(false)">{{ tx.close }}</button>
          </div>
        }
      </div>
    }
  `,
})
export class ContextBarComponent {
  protected readonly t = T;
  /** Same texts, for the rules popover, where `t` is the loop's rule. */
  protected readonly tx = T;
  protected readonly view = inject(ViewService);
  protected readonly leagues = inject(LeagueService);
  protected readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly rules = RULES;
  protected readonly rulesOpen = signal(false);
  protected readonly draft = signal<Partial<Record<RuleKey, number>>>({});
  protected readonly busy = signal(false);
  protected text(key: RuleKey, v: number): string { return ruleText(key, v, this.view.perDiv()); }
  protected readonly unit = UNIT;
  private readonly api = inject(ApiService);
  private readonly phases = computed(() => this.view.ctx()?.phases ?? []);

  constructor() {
    // A slider keeps its dragged value until the new rules come back.
    effect(() => { this.view.ctx(); this.draft.set({}); });
    // A browser that never picked a unit follows the account; a pick is told to the account once, for Telegram and push.
    effect(() => {
      const me = this.auth.me();
      if (!me?.signedIn || !me.unit) return;
      if (!UNIT_PICKED) { if (me.unit !== UNIT) setUnit(parseUnit(me.unit) ?? 'div'); }
      else if (unitSent() !== UNIT) void this.sendUnit(UNIT);
    });
  }

  private sendUnit(u: UnitCode): Promise<void> {
    return this.api.setUnit(u).then(() => markUnitSent(u), () => undefined);
  }
  protected async pickUnit(u: UnitCode): Promise<void> {
    if (u === UNIT) return;
    if (this.auth.signedIn()) await this.sendUnit(u);
    setUnit(u);
  }

  protected phase(i: number): string { return this.phases().find((p) => p.index === i)?.label ?? ''; }
  protected pct(v: number): string { return `${Math.round(v * 100)}%`; }

  protected onLeague(e: Event): void {
    const v = (e.target as HTMLSelectElement).value;
    this.leagues.select(v === '' ? null : Number(v));
  }
  protected onFrom(e: Event): void {
    const v = (e.target as HTMLSelectElement).value;
    const from = v === '' ? null : Number(v);
    const to = this.view.to();
    this.view.setSpan(from, from !== null && to !== null && to <= from ? null : to);
  }
  protected onTo(e: Event): void {
    const v = (e.target as HTMLSelectElement).value;
    this.view.setSpan(this.view.from(), v === '' ? null : Number(v));
  }

  protected drag(key: RuleKey, e: Event): void {
    this.draft.update((d) => ({ ...d, [key]: Number((e.target as HTMLInputElement).value) }));
  }
  protected async commit(key: RuleKey, e: Event): Promise<void> {
    await this.save({ [key]: Number((e.target as HTMLInputElement).value) });
  }
  protected async reset(): Promise<void> { await this.save(null); }
  private async save(patch: Partial<Record<RuleKey, number>> | null): Promise<void> {
    this.busy.set(true);
    try { await this.view.setRules(patch); } finally { this.busy.set(false); }
  }

  protected outside(e: MouseEvent): void {
    if (this.rulesOpen() && !this.host.nativeElement.contains(e.target as Node | null)) this.rulesOpen.set(false);
  }
}
