import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Scenario, TourStep } from './help.types';
import { pageHelp } from './registry';
import { TourService } from './tour';
import { ViewService } from '../core/view.service';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    pillTip: (title: string) => `Guides are off. Show the guide for ${title} (the context bar turns them all back on)`,
    pill: '? Guide',
    region: (title: string) => `Guide: ${title}`,
    tag: 'GUIDE',
    tourTip: 'Walk through this page, element by element (or press ?)',
    tour: '▶ Take the tour',
    fullGuide: 'Full guide',
    hideTip: 'Fold this guide away (remembered for this page)',
    hide: '✕ Hide guide',
    howToPage: 'How to use this page ▾',
    peekTip: 'Guides are off: hide this one again',
    whatItIs: 'What it is',
    why: 'Why you would use it',
    openIt: (cadence: string) => `Open it: ${cadence}`,
    howTo: 'How to use it',
    when: 'When you would come here',
    showMe: '▶ Show me',
    related: 'Related:',
    tourOf: (title: string) => `${title} tour`,
  },
  ru: {
    pillTip: (title) => `Руководства выключены. Показать руководство для страницы «${title}» (в панели контекста можно снова включить все)`,
    pill: '? Руководство',
    region: (title) => `Руководство: ${title}`,
    tag: 'РУКОВОДСТВО',
    tourTip: 'Пройти по странице, элемент за элементом (или нажмите ?)',
    tour: '▶ Экскурсия',
    fullGuide: 'Полное руководство',
    hideTip: 'Свернуть руководство (запоминается для этой страницы)',
    hide: '✕ Скрыть руководство',
    howToPage: 'Как пользоваться этой страницей ▾',
    peekTip: 'Руководства выключены: снова скрыть это',
    whatItIs: 'Что это',
    why: 'Зачем это нужно',
    openIt: (cadence) => `Когда открывать: ${cadence}`,
    howTo: 'Как пользоваться',
    when: 'Когда сюда заходить',
    showMe: '▶ Показать',
    related: 'Связанные:',
    tourOf: (title) => `Экскурсия: ${title}`,
  },
});

const OPEN_KEY = 'help.open.';

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Open state per page: open on the first visit, then whatever the reader last chose. */
export function initialOpen(key: string, s: Storage | null = storage()): boolean {
  const v = s?.getItem(OPEN_KEY + key);
  return v === null || v === undefined ? true : v === '1';
}

/**
 * The help bar at the top of every page: one slim line ("How to use this page · Take the tour") that opens into what the
 * page is for, a numbered how-to, scenarios with "Show me" mini-tours, and related pages.
 */
@Component({
  selector: 'app-page-help',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styles: `
    :host { display: block; margin: -2px 0 12px; }
    .wrap { border: 1px solid var(--help-border); border-left: 4px solid var(--help-accent); border-radius: 4px; background: var(--help-bg); }
    .bar { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; padding: 6px 10px; font-size: .75rem; }
    .tag { font: 700 .625rem var(--sans); letter-spacing: .1em; color: var(--help-bg); background: var(--help-accent); border-radius: 3px; padding: 2px 6px; }
    .bar .q { color: var(--help-accent); font-style: italic; flex: 1; min-width: 200px; font-size: .8125rem; }
    .bar button { font-size: .75rem; padding: 3px 10px; border-color: var(--help-border); background: var(--help-bg-2); color: var(--help-accent); }
    .bar button.hide { font-weight: 600; padding: 4px 14px; font-size: .8125rem; }
    .bar a { color: var(--help-accent); }
    .bar .tour.pulse { animation: pulse 2s ease-in-out 3; }
    @keyframes pulse { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 0 4px var(--help-border); } }
    .body { border-top: 1px solid var(--help-border); padding: 12px 14px 8px; animation: open .22s ease-out; transform-origin: top; }
    @keyframes open { from { opacity: 0; transform: scaleY(.96); } to { opacity: 1; transform: none; } }
    .grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 8px 22px; }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
    h4 { margin: 0 0 4px; font: 600 .6875rem var(--sans); text-transform: uppercase; letter-spacing: .06em; color: var(--help-accent); }
    p { margin: 0 0 8px; line-height: 1.5; }
    ol { margin: 0 0 8px; padding-left: 20px; line-height: 1.5; }
    ol li { margin-bottom: 2px; }
    .scen { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; margin-bottom: 8px; }
    .sc { border: 1px solid var(--help-border); border-left: 3px solid var(--help-accent); border-radius: 3px; padding: 7px 10px; background: var(--help-bg-2);
      display: flex; flex-direction: column; gap: 4px; }
    .sc strong { color: var(--heading); }
    .sc .t { font-size: .75rem; line-height: 1.45; flex: 1; }
    .sc button { align-self: flex-start; font-size: .6875rem; padding: 1px 8px; }
    .rel { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: .75rem; }
    .rel span { color: var(--muted); }
    .rel a { color: var(--help-accent); }
    .cad { color: var(--muted); font-size: .75rem; }
    .pill { display: inline-flex; gap: 6px; align-items: center; font-size: .6875rem; padding: 1px 9px; border-radius: 10px;
      border: 1px solid var(--help-border); background: var(--help-bg); color: var(--help-accent); cursor: pointer; }
    :host(.off) { margin: -6px 0 8px; text-align: right; }
  `,
  host: { '[class.open]': 'open()', '[class.off]': '!shown()' },
  template: `
    @if (help(); as h) {
      @if (!shown()) {
        <button type="button" class="pill" (click)="peek.set(true)" [title]="t.pillTip(h.title)">{{ t.pill }}</button>
      } @else {
        <div class="wrap" role="region" [attr.aria-label]="t.region(h.title)">
          <div class="bar">
            <span class="tag">{{ t.tag }}</span>
            <span class="q">{{ h.question }}</span>
            <button type="button" class="tour" [class.pulse]="firstVisit" (click)="tourAll()" [title]="t.tourTip">{{ t.tour }}</button>
            <a routerLink="/help" [fragment]="h.key">{{ t.fullGuide }}</a>
            @if (open()) {
              <button type="button" class="hide" (click)="toggle()" aria-expanded="true" [title]="t.hideTip">{{ t.hide }}</button>
            } @else {
              <button type="button" class="hide" (click)="toggle()" aria-expanded="false">{{ t.howToPage }}</button>
            }
            @if (peek()) { <button type="button" (click)="peek.set(false)" [title]="t.peekTip">×</button> }
          </div>
          @if (open()) {
            <div class="body">
              <div class="grid">
                <div>
                  <h4>{{ t.whatItIs }}</h4>
                  <p>{{ h.what }}</p>
                  <h4>{{ t.why }}</h4>
                  <p>{{ h.why }}</p>
                  <p class="cad">{{ t.openIt(h.cadence) }}</p>
                </div>
                <div>
                  <h4>{{ t.howTo }}</h4>
                  <ol>@for (s of h.howTo; track $index) { <li>{{ s }}</li> }</ol>
                </div>
              </div>
              @if (h.scenarios.length) {
                <h4>{{ t.when }}</h4>
                <div class="scen">
                  @for (s of h.scenarios; track s.title) {
                    <div class="sc">
                      <strong>{{ s.title }}</strong>
                      <span class="t">{{ s.text }}</span>
                      @if (s.show?.length) { <button type="button" (click)="tourScenario(s)">{{ t.showMe }}</button> }
                    </div>
                  }
                </div>
              }
              @if (h.related?.length) {
                <div class="rel"><span>{{ t.related }}</span>
                  @for (r of h.related; track r.route) { <a [routerLink]="r.route" [title]="r.why">{{ r.label }}</a> }
                </div>
              }
            </div>
          }
        </div>
      }
    }
  `,
})
export class PageHelpComponent {
  protected readonly t = T;
  readonly key = input.required<string>();
  private readonly tours = inject(TourService);
  protected readonly help = computed(() => pageHelp(this.key()));
  private readonly view = inject(ViewService);
  /** Shown for this page although guides are off (the "? Guide" pill). */
  protected readonly peek = signal(false);
  protected readonly shown = computed(() => this.view.helpOn() || this.peek());
  private readonly openState = signal<boolean | null>(null);
  protected readonly open = computed(() => this.openState() ?? initialOpen(this.key()));
  protected readonly firstVisit = storage()?.getItem(OPEN_KEY + 'seen') === null;

  protected toggle(): void {
    const next = !this.open();
    this.openState.set(next);
    try { storage()?.setItem(OPEN_KEY + this.key(), next ? '1' : '0'); storage()?.setItem(OPEN_KEY + 'seen', '1'); } catch { /* blocked */ }
  }
  protected tourAll(): void {
    const h = this.help();
    if (h) this.tours.start(T.tourOf(h.title), h.steps);
  }
  protected tourScenario(s: Scenario): void {
    const h = this.help();
    if (!h || !s.show) return;
    const steps = s.show.map((t) => (typeof t === 'string' ? h.steps.find((x) => x.target === t) : t)).filter((x): x is TourStep => !!x);
    this.tours.start(s.title, steps.length ? steps : h.steps);
  }
}
