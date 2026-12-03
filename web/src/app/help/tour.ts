import { ChangeDetectionStrategy, Component, DOCUMENT, DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { TourStep } from './help.types';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    missing: 'This part is not on screen right now (no data yet, or it needs sign-in), so there is nothing to point at.',
    step: (n: number) => `Step ${n}`,
    close: 'Close', back: 'Back', done: 'Done', next: 'Next',
    hint: '← → to step · Esc to close',
  },
  ru: {
    missing: 'Этой части сейчас нет на экране (данных пока нет или нужен вход), поэтому показать нечего.',
    step: (n) => `Шаг ${n}`,
    close: 'Закрыть', back: 'Назад', done: 'Готово', next: 'Далее',
    hint: '← → листать · Esc закрыть',
  },
});

interface Tour { title: string; steps: readonly TourStep[]; index: number }

/** Starts, steps through and ends guided tours. One tour at a time. */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly router = inject(Router);
  readonly tour = signal<Tour | null>(null);

  start(title: string, steps: readonly TourStep[]): void {
    if (steps.length) this.tour.set({ title, steps, index: 0 });
  }
  /** Go to `route` first (keeping the league), then start: the tour waits for its first element to render. */
  async startOn(route: string, title: string, steps: readonly TourStep[]): Promise<void> {
    const league = this.router.routerState.snapshot.root.queryParamMap.get('league');
    if (this.router.url.split('?')[0] !== route) await this.router.navigate([route], { queryParams: league ? { league } : {} });
    this.start(title, steps);
  }
  next(): void { this.tour.update((t) => (t && t.index < t.steps.length - 1 ? { ...t, index: t.index + 1 } : null)); }
  back(): void { this.tour.update((t) => (t && t.index > 0 ? { ...t, index: t.index - 1 } : t)); }
  go(i: number): void { this.tour.update((t) => (t ? { ...t, index: i } : t)); }
  close(): void { this.tour.set(null); }
}

const PAD = 6;
/** How long a step waits for its element (data still loading) before showing the step without a spotlight. */
const WAIT_MS = 2500;

/**
 * The tour overlay: dims the page, moves an animated spotlight to the step's element (scrolling it into view), and
 * shows the step's text beside it. Arrow keys and Enter step, Esc closes. A step whose element is not on the page
 * (an empty state, a part that needs sign-in) is shown centred, with a note.
 */
@Component({
  selector: 'app-tour',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'key($event)' },
  styles: `
    .catch { position: fixed; inset: 0; z-index: 900; background: transparent; }
    .catch.dim { background: rgba(0, 0, 0, .55); }
    .spot { position: fixed; z-index: 901; border-radius: 6px; pointer-events: none;
      box-shadow: 0 0 0 200vmax rgba(0, 0, 0, .55), 0 0 0 2px var(--rule-hi), 0 0 24px 4px var(--accent);
      transition: top .38s cubic-bezier(.2,.8,.2,1), left .38s cubic-bezier(.2,.8,.2,1), width .38s cubic-bezier(.2,.8,.2,1), height .38s cubic-bezier(.2,.8,.2,1); }
    .spot::after { content: ''; position: absolute; inset: -4px; border-radius: 8px; border: 2px solid var(--accent);
      animation: ring 1.6s ease-out infinite; }
    @keyframes ring { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.06); } }
    .card { position: fixed; z-index: 902; width: min(380px, calc(100vw - 24px)); background: var(--panel); color: var(--text);
      border: 1px solid var(--rule-hi); border-radius: 6px; padding: 12px 14px 10px; box-shadow: 0 10px 40px var(--shadow);
      transition: top .38s cubic-bezier(.2,.8,.2,1), left .38s cubic-bezier(.2,.8,.2,1); }
    .card.center { left: 50% !important; top: 30% !important; transform: translateX(-50%); }
    .card .k { font: .6875rem var(--mono); color: var(--muted); display: flex; justify-content: space-between; gap: 8px; }
    .card h3 { margin: 4px 0 6px; font: 600 .9375rem var(--display); color: var(--accent); text-transform: none; letter-spacing: .02em; }
    .card p { margin: 0 0 8px; line-height: 1.5; animation: fade .3s ease-out; }
    .card .missing { font-size: .75rem; color: var(--warn); }
    .dots { display: flex; gap: 5px; margin: 6px 0 8px; flex-wrap: wrap; }
    .dots button { width: 9px; height: 9px; min-width: 0; padding: 0; border-radius: 50%; border: 1px solid var(--rule); background: transparent; }
    .dots button.on { background: var(--accent); border-color: var(--accent); }
    .dots button.done { background: var(--rule); }
    .row { display: flex; gap: 8px; align-items: center; }
    .row .sp { flex: 1; }
    .row .primary { background: var(--blood); color: var(--on-blood); border-color: var(--blood); }
    .hint { font-size: .6875rem; color: var(--muted); margin-top: 6px; }
    @keyframes fade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  `,
  template: `
    @if (tour.tour(); as t) {
      @let s = t.steps[t.index];
      <div class="catch" [class.dim]="!rect()" (click)="tour.close()"></div>
      @if (rect(); as r) {
        <div class="spot" [style.top.px]="r.top - pad" [style.left.px]="r.left - pad" [style.width.px]="r.width + pad * 2" [style.height.px]="r.height + pad * 2"></div>
      }
      <div class="card" [class.center]="!rect()" [style.top.px]="card().top" [style.left.px]="card().left" role="dialog" aria-modal="true" [attr.aria-label]="t.title">
        <div class="k"><span>{{ t.title }}</span><span>{{ t.index + 1 }} / {{ t.steps.length }}</span></div>
        @for (i of [t.index]; track i) {
          <h3>{{ s.title }}</h3>
          <p>{{ s.text }}</p>
        }
        @if (missing()) { <p class="missing">{{ tx.missing }}</p> }
        <div class="dots">
          @for (x of t.steps; track $index) {
            <button type="button" [class.on]="$index === t.index" [class.done]="$index < t.index" (click)="tour.go($index)" [attr.aria-label]="tx.step($index + 1)"></button>
          }
        </div>
        <div class="row">
          <button type="button" (click)="tour.close()">{{ tx.close }}</button>
          <span class="sp"></span>
          <button type="button" (click)="tour.back()" [disabled]="t.index === 0">{{ tx.back }}</button>
          <button type="button" class="primary" (click)="tour.next()">{{ t.index === t.steps.length - 1 ? tx.done : tx.next }}</button>
        </div>
        <div class="hint">{{ tx.hint }}</div>
      </div>
    }
  `,
})
export class TourComponent {
  protected readonly tx = T;
  protected readonly tour = inject(TourService);
  private readonly doc = inject(DOCUMENT);
  protected readonly pad = PAD;
  protected readonly rect = signal<{ top: number; left: number; width: number; height: number } | null>(null);
  protected readonly missing = signal(false);
  private frame = 0;
  private stepStart = 0;
  private scrolledFor: Element | null = null;

  constructor() {
    effect(() => {
      const t = this.tour.tour();
      cancelAnimationFrame(this.frame);
      this.rect.set(null);
      this.missing.set(false);
      this.scrolledFor = null;
      if (!t) return;
      this.stepStart = performance.now();
      const target = t.steps[t.index].target;
      const tick = () => {
        this.measure(target);
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
  }

  /** Card below the spotlight when it fits, else above, else beside it; clamped to the window. */
  protected readonly card = computed(() => {
    const r = this.rect();
    const w = this.doc.defaultView?.innerWidth ?? 1200, h = this.doc.defaultView?.innerHeight ?? 800;
    if (!r) return { top: 0, left: 0 };
    const cw = Math.min(380, w - 24), ch = 220;
    const left = Math.max(12, Math.min(r.left, w - cw - 12));
    if (r.top + r.height + PAD + 12 + ch < h) return { top: r.top + r.height + PAD + 12, left };
    if (r.top - PAD - 12 - ch > 0) return { top: r.top - PAD - 12 - ch, left };
    return { top: Math.max(12, Math.min(r.top, h - ch - 12)), left: r.left + r.width + cw + 24 < w ? r.left + r.width + PAD + 12 : 12 };
  });

  private measure(target: string): void {
    const el = [...this.doc.querySelectorAll(`[data-help="${target}"]`)].find((e) => (e as HTMLElement).offsetParent !== null || e.getClientRects().length);
    if (!el) {
      if (performance.now() - this.stepStart > WAIT_MS && !this.missing()) this.missing.set(true);
      if (this.rect()) this.rect.set(null);
      return;
    }
    if (this.missing()) this.missing.set(false);
    if (this.scrolledFor !== el) {
      this.scrolledFor = el;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    const b = el.getBoundingClientRect();
    // Very tall targets (a whole table): spotlight the visible part only.
    const vh = this.doc.defaultView?.innerHeight ?? 800;
    const top = Math.max(b.top, 8), bottom = Math.min(b.bottom, vh - 8);
    const next = { top, left: b.left, width: b.width, height: Math.max(bottom - top, 24) };
    const cur = this.rect();
    if (!cur || Math.abs(cur.top - next.top) > 0.5 || Math.abs(cur.left - next.left) > 0.5 || Math.abs(cur.width - next.width) > 0.5
      || Math.abs(cur.height - next.height) > 0.5) this.rect.set(next);
  }

  protected key(e: KeyboardEvent): void {
    if (!this.tour.tour()) return;
    if (e.key === 'Escape') this.tour.close();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); this.tour.next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.tour.back(); }
  }
}
