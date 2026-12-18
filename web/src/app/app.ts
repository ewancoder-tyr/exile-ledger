import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AccountWidgetComponent } from './auth/account-widget.component';
import { AppUpdateService } from './core/app-update.service';
import { DensityService } from './core/density.service';
import { ViewService } from './core/view.service';
import { StatusService } from './core/status.service';
import { ThemeService } from './core/theme.service';
import { ContextBarComponent } from './shared/context-bar.component';
import { DataAgeComponent } from './shared/data-age.component';
import { LookupSearchComponent } from './shared/lookup-search.component';
import { LangToggleComponent } from './shared/lang-toggle.component';
import { PAGES } from './help/registry';
import { TipComponent } from './help/tip';
import { TourComponent, TourService } from './help/tour';
import { dict } from './core/i18n';

interface NavLink { path: string; label: string; hint: string }
interface NavGroup { label: string; hint: string; links: readonly NavLink[] }
type NavEntry = NavLink | NavGroup;

/**
 * The navigation: the four pages used every session on top, the market and research pages in two menus. A grouped
 * page also shows its siblings as tabs under the header, so moving between related pages is one click.
 */
const NAV_T = dict<readonly NavEntry[]>({
  en: [
    { path: '/', label: 'Today', hint: 'Your next session: what to sell, convert or buy, sized to your stash' },
    { path: '/find', label: 'Find', hint: 'Search anything (or paste a drop): everything this site knows about it, on one page' },
    { path: '/decide', label: 'Decide', hint: 'One verdict for every item: buy, sell now, hold, store or vendor' },
    { path: '/loot', label: 'Loot', hint: 'Price-check a drop; what to list, keep or vendor; loot filter' },
    { path: '/stash', label: 'Stash', hint: 'Enter what you hold so advice is sized to you' },
    { label: 'Economy', hint: 'What the market is doing right now', links: [
      { path: '/overview', label: 'Overview', hint: 'Div:Ex, Chaos:Div, activity and the biggest movers' },
      { path: '/exchange', label: 'Currency Exchange', hint: 'Every currency priced in Div, Ex and Chaos at once, cheapest first, with 24h moves' },
      { path: '/market', label: 'Market', hint: 'Screener over every exchange item, with filters and saved views' },
      { path: '/uniques', label: 'Uniques', hint: 'Every unique\'s price, listings and day-by-day history' },
    ] },
    { label: 'Research', hint: 'What past leagues teach, and how far to trust it', links: [
      { path: '/plan', label: 'Plan ahead', hint: 'What rose and fell between any two league phases' },
      { path: '/hold', label: 'Where to hold', hint: 'Which asset keeps your wealth best over your horizon' },
      { path: '/track-record', label: 'Track record', hint: 'How often the predictions were right' },
      { path: '/longterm', label: 'Long term', hint: 'Stores of value in the permanent league' },
    ] },
  ],
  ru: [
    { path: '/', label: 'Сегодня', hint: 'Ваша следующая сессия: что продать, обменять или купить, с учётом вашего тайника' },
    { path: '/find', label: 'Найти', hint: 'Найдите что угодно (или вставьте дроп): всё, что сайт о нём знает, на одной странице' },
    { path: '/decide', label: 'Решить', hint: 'Один вердикт для каждого предмета: купить, продать сейчас, держать, хранить или продать торговцу' },
    { path: '/loot', label: 'Добыча', hint: 'Проверка цены дропа; что выставить, оставить или продать торговцу; фильтр добычи' },
    { path: '/stash', label: 'Тайник', hint: 'Укажите, что у вас есть, чтобы советы учитывали ваши запасы' },
    { label: 'Экономика', hint: 'Что рынок делает прямо сейчас', links: [
      { path: '/overview', label: 'Обзор', hint: 'Div:Ex, Chaos:Div, активность и самые большие движения цен' },
      { path: '/exchange', label: 'Биржа валют', hint: 'Каждая валюта в Div, Ex и Chaos сразу, от дешёвых к дорогим, с изменением за 24ч' },
      { path: '/market', label: 'Рынок', hint: 'Скринер по всем предметам биржи, с фильтрами и сохранёнными видами' },
      { path: '/uniques', label: 'Уникальные', hint: 'Цена, число предложений и история по дням для каждого уникального предмета' },
    ] },
    { label: 'Исследования', hint: 'Чему учат прошлые лиги и насколько этому можно верить', links: [
      { path: '/plan', label: 'План', hint: 'Что росло и падало между любыми двумя фазами лиги' },
      { path: '/hold', label: 'Где хранить', hint: 'Какой актив лучше всего сохраняет капитал до вашего горизонта' },
      { path: '/track-record', label: 'Точность', hint: 'Как часто прогнозы сбывались' },
      { path: '/longterm', label: 'Долгий срок', hint: 'Средства сбережения в постоянной лиге' },
    ] },
  ],
});
export const NAV: readonly NavEntry[] = NAV_T;

const T = dict({
  en: {
    help: 'Help',
    helpTip: 'How to use this site: where to start, every page, every feature (press ? on any page for its tour)',
    newestHour: 'newest hour',
    backfillTip: 'Raw hours fetched of the hours expected since CX history began',
    backfill: 'backfill',
    apiDown: 'API unreachable',
    dataBehind: 'data behind:',
    gearTip: 'Settings, theme and text size',
    settings: '⚙ Settings',
    settingsHint: 'Your league, plan, milestones, level, sell bar and rules: every advice screen reads them',
    lightTheme: '☀ Light theme',
    darkTheme: '☾ Dark theme',
    switchTheme: (other: 'light' | 'dark') => `Switch to the ${other} theme`,
    compact: 'A↓ Compact text',
    comfort: 'A↑ Comfort text',
    compactHint: 'Small text, everything on one screen',
    comfortHint: 'Larger text and roomier layout (also fits a phone)',
    dataHealth: 'Data health',
    dataHealthHint: 'Every data source, its newest hour and any holes',
    updateReady: 'A new version of the app is ready.',
    reload: 'Reload',
    footerGgg: 'This product isn\'t affiliated with or endorsed by Grinding Gear Games in any way.',
    footerCharts: 'Charts by',
    footerTimes: 'Times in Asia/Tbilisi. Advice only: you place every order yourself.',
    tour: (title: string) => `${title} tour`,
  },
  ru: {
    help: 'Справка',
    helpTip: 'Как пользоваться сайтом: с чего начать, каждая страница, каждая функция (нажмите ? на любой странице для экскурсии по ней)',
    newestHour: 'последний час',
    backfillTip: 'Сколько сырых часов загружено из ожидаемых с начала истории CX',
    backfill: 'загрузка истории',
    apiDown: 'API недоступен',
    dataBehind: 'данные отстают:',
    gearTip: 'Настройки, тема и размер текста',
    settings: '⚙ Настройки',
    settingsHint: 'Ваша лига, план, этапы, уровень, порог продажи и правила: их читает каждый экран с советами',
    lightTheme: '☀ Светлая тема',
    darkTheme: '☾ Тёмная тема',
    switchTheme: (other) => `Переключиться на ${other === 'light' ? 'светлую' : 'тёмную'} тему`,
    compact: 'A↓ Компактный текст',
    comfort: 'A↑ Крупный текст',
    compactHint: 'Мелкий текст, всё на одном экране',
    comfortHint: 'Крупнее текст и свободнее раскладка (подходит и для телефона)',
    dataHealth: 'Состояние данных',
    dataHealthHint: 'Каждый источник данных, его последний час и пропуски',
    updateReady: 'Готова новая версия приложения.',
    reload: 'Обновить',
    // The disclaimer stays in English too: GGG's required wording, then a translation.
    footerGgg: 'This product isn\'t affiliated with or endorsed by Grinding Gear Games in any way. (Этот продукт никак не связан с Grinding Gear Games и не одобрен ею.)',
    footerCharts: 'Графики:',
    footerTimes: 'Время по Asia/Tbilisi. Только советы: каждый ордер вы размещаете сами.',
    tour: (title) => `Экскурсия: ${title}`,
  },
});
const isGroup = (e: NavEntry): e is NavGroup => 'links' in e;

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ContextBarComponent, DataAgeComponent, LookupSearchComponent, AccountWidgetComponent, LangToggleComponent, TipComponent, TourComponent],
  host: { '(document:keydown)': 'shortcut($event)' },
  template: `
    <header class="top">
      <a class="brand" routerLink="/" [queryParams]="q()">exile-ledger</a>
      <nav>
        @for (n of nav; track n.label) {
          @if (isGroup(n)) {
            <div class="menu" [class.active]="group()?.label === n.label" [class.open]="openMenu() === n.label"
              (mouseenter)="openMenu.set(n.label)" (mouseleave)="openMenu.set(null)" (focusout)="menuBlur($event)">
              <button type="button" class="menu-btn" [title]="n.hint" [attr.aria-expanded]="openMenu() === n.label"
                (click)="openMenu.set(openMenu() === n.label ? null : n.label)">{{ n.label }} ▾</button>
              <div class="menu-list" role="menu">
                @for (l of n.links; track l.path) {
                  <a role="menuitem" [routerLink]="l.path" [queryParams]="q()" routerLinkActive="active" (click)="openMenu.set(null)">
                    <strong>{{ l.label }}</strong><span>{{ l.hint }}</span></a>
                }
              </div>
            </div>
          } @else {
            <a [routerLink]="n.path" [queryParams]="q()" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: n.path === '/' }" [title]="n.hint">{{ n.label }}</a>
          }
        }
        <a routerLink="/help" [queryParams]="q()" routerLinkActive="active" class="help-link" [title]="t.helpTip">{{ t.help }}</a>
      </nav>
      <span class="spacer"></span>
      <app-lookup-search />
      <app-data-age class="hdr-age" [label]="t.newestHour" [hour]="status.value()?.newestHour" />
      @if (status.backfilling()) {
        <span class="badge warn" [title]="t.backfillTip">
          {{ t.backfill }} {{ status.value()!.backfillPercent.toFixed(1) }}%
        </span>
      }
      @if (status.status.error()) { <span class="badge err">{{ t.apiDown }}</span> }
      @if (status.lagging().length) {
        <a class="badge warn" routerLink="/data" [title]="laggingTip()">{{ t.dataBehind }} {{ status.lagging().length }}</a>
      }
      <div class="menu gear" [class.open]="openMenu() === 'gear'" (focusout)="menuBlur($event)">
        <button type="button" class="menu-btn" [class.active]="settingsActive()" (click)="openMenu.set(openMenu() === 'gear' ? null : 'gear')"
          [attr.aria-expanded]="openMenu() === 'gear'" [title]="t.gearTip">⚙ ▾</button>
        <div class="menu-list right" role="menu">
          <a role="menuitem" routerLink="/settings" [queryParams]="q()" (click)="openMenu.set(null)">
            <strong>{{ t.settings }}</strong><span>{{ t.settingsHint }}</span></a>
          <button role="menuitem" type="button" (click)="theme.toggle()">
            <strong>{{ theme.theme() === 'dark' ? t.lightTheme : t.darkTheme }}</strong><span>{{ t.switchTheme(other()) }}</span></button>
          <button role="menuitem" type="button" (click)="density.toggle()" [attr.aria-pressed]="density.density() === 'comfort'">
            <strong>{{ density.density() === 'comfort' ? t.compact : t.comfort }}</strong>
            <span>{{ density.density() === 'comfort' ? t.compactHint : t.comfortHint }}</span></button>
          <a role="menuitem" routerLink="/data" (click)="openMenu.set(null)"><strong>{{ t.dataHealth }}</strong><span>{{ t.dataHealthHint }}</span></a>
        </div>
      </div>
      <app-lang-toggle />
      <app-account-widget />
    </header>
    <app-context-bar />

    @if (update.ready()) {
      <div class="update-bar" role="status">{{ t.updateReady }}
        <button type="button" (click)="update.reload()">{{ t.reload }}</button></div>
    }
    @if (group(); as g) {
      <nav class="subnav" [attr.aria-label]="g.label">
        <span class="g">{{ g.label }}</span>
        @for (l of g.links; track l.path) {
          <a [routerLink]="l.path" [queryParams]="q()" routerLinkActive="active" [title]="l.hint">{{ l.label }}</a>
        }
      </nav>
    }
    <main><router-outlet /></main>
    <app-tip />
    <app-tour />

    <footer>
      <span>{{ t.footerGgg }}</span>
      <span>{{ t.footerCharts }} <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a> Lightweight Charts.</span>
      <span class="muted">{{ t.footerTimes }}</span>
      <a routerLink="/data">{{ t.dataHealth }}</a>
      <a routerLink="/help">{{ t.help }}</a>
    </footer>
  `,
})
export class App {
  protected readonly view = inject(ViewService);
  protected readonly status = inject(StatusService);
  protected readonly theme = inject(ThemeService);
  protected readonly density = inject(DensityService);
  protected readonly update = inject(AppUpdateService);
  protected laggingTip(): string { return this.status.lagging().map((s) => `${s.label}: ${s.state}`).join('\n'); }
  protected readonly t = T;
  protected other(): 'light' | 'dark' { return this.theme.theme() === 'dark' ? 'light' : 'dark'; }
  protected readonly nav = NAV;
  protected readonly isGroup = isGroup;
  private readonly router = inject(Router);
  private readonly tours = inject(TourService);
  protected readonly openMenu = signal<string | null>(null);
  private readonly path = toSignal(this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url.split(/[?#]/)[0])),
    { initialValue: this.router.url.split(/[?#]/)[0] });
  /** The menu group of the current page (an item page belongs to Economy). */
  protected readonly group = computed(() => {
    const p = this.path();
    return NAV.filter(isGroup).find((g) => g.links.some((l) => l.path === p || (p.startsWith('/item/') && l.path === '/market'))) ?? null;
  });
  protected menuBlur(e: FocusEvent): void {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) this.openMenu.set(null);
  }
  /** "?" anywhere outside a text field starts the current page's tour. */
  protected shortcut(e: KeyboardEvent): void {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || this.tours.tour()) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
    const p = this.path();
    const page = PAGES.find((x) => x.route === p || (p.startsWith('/item/') && x.key === 'item'));
    if (!page) return;
    e.preventDefault();
    this.tours.start(T.tour(page.title), page.steps);
  }
  /** Nav links keep a picked league and span (shareable URLs); automatic leaves them out. */
  protected q() { return this.view.q(); }
  protected readonly settingsActive = computed(() => this.path() === '/settings');
}
