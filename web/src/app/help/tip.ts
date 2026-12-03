import { ChangeDetectionStrategy, Component, DOCUMENT, Directive, ElementRef, Injectable, OnDestroy, computed, inject, input, signal } from '@angular/core';
import type { Term } from './help.types';
import { term } from './glossary';
import { dict } from '../core/i18n';

const T = dict({ en: { howTo: 'How to use:', here: 'Here:' }, ru: { howTo: 'Как использовать:', here: 'Здесь:' } });

interface Tip { term: Term | null; note: string | null; rect: DOMRect }

/** The one floating tooltip of the app: set by `appTerm` elements, drawn by `<app-tip>` in the shell. */
@Injectable({ providedIn: 'root' })
export class TipService {
  readonly tip = signal<Tip | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Hovered terms, outermost first: leaving a term nested in another brings the outer one's tooltip back. */
  private stack: { owner: object; tip: Tip }[] = [];

  show(owner: object, t: Tip, delay = 220): void {
    this.clear();
    this.stack = [...this.stack.filter((x) => x.owner !== owner), { owner, tip: t }];
    this.timer = setTimeout(() => this.tip.set(t), delay);
  }
  hide(owner: object): void {
    if (!this.stack.some((x) => x.owner === owner)) return;
    this.clear();
    this.stack = this.stack.filter((x) => x.owner !== owner);
    this.tip.set(this.stack.at(-1)?.tip ?? null);
  }
  /** Scrolling moves the elements away from their tooltips: drop them all. */
  reset(): void {
    this.clear();
    this.stack = [];
    this.tip.set(null);
  }
  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/**
 * Marks an element as a glossary term: dotted underline, and on hover or focus a tooltip with what the term is and how
 * to use it. A `title` on the same element becomes the tooltip's "here" note instead of a second, native tooltip.
 * `[appTerm]` may be empty (no term): then the element is left alone.
 */
@Directive({
  selector: '[appTerm]',
  host: {
    '[class.term]': '!!entry()',
    '(mouseenter)': 'enter()',
    '(mouseleave)': 'leave()',
    '(focusin)': 'enter(0)',
    '(focusout)': 'leave()',
  },
})
export class TermDirective implements OnDestroy {
  readonly appTerm = input<string | null | undefined>();
  /** Extra context for this spot, shown under the glossary text. */
  readonly termNote = input<string | null | undefined>();
  protected readonly entry = computed(() => { const k = this.appTerm(); return k ? term(k) : null; });
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tips = inject(TipService);
  private savedTitle: string | null = null;

  protected enter(delay?: number): void {
    const t = this.entry();
    if (!t) return;
    const el = this.el.nativeElement;
    const title = el.getAttribute('title');
    if (title) { this.savedTitle = title; el.removeAttribute('title'); }
    const note = [this.termNote(), this.savedTitle].filter((s): s is string => !!s && s !== t.what).join('\n') || null;
    this.tips.show(this, { term: t, note, rect: el.getBoundingClientRect() }, delay);
  }
  protected leave(): void {
    const el = this.el.nativeElement;
    // Angular may have rebound [title] meanwhile; only restore when the attribute is still gone.
    if (this.savedTitle !== null && !el.hasAttribute('title')) el.setAttribute('title', this.savedTitle);
    this.savedTitle = null;
    this.tips.hide(this);
  }
  ngOnDestroy(): void { this.tips.hide(this); }
}

/** Draws the current tooltip next to its element, flipping above it near the bottom of the window. */
@Component({
  selector: 'app-tip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:scroll)': 'tips.reset()' },
  styles: `
    .tip { position: fixed; z-index: 1000; max-width: 340px; padding: 8px 11px; pointer-events: none;
      background: var(--panel); color: var(--text); border: 1px solid var(--rule-hi); border-radius: 4px;
      box-shadow: 0 6px 22px var(--shadow); font-size: .75rem; line-height: 1.45; animation: tip-in .14s ease-out; }
    .t { font-weight: 600; color: var(--accent); margin-bottom: 3px; }
    .use { margin-top: 5px; color: var(--heading); }
    .use b { color: var(--accent); font-weight: 600; }
    .note { margin-top: 5px; padding-top: 5px; border-top: 1px dashed var(--border); color: var(--muted); white-space: pre-line; }
    @keyframes tip-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
  `,
  template: `
    @if (tips.tip(); as t) {
      <div class="tip" role="tooltip" [style.left.px]="pos().left" [style.top.px]="pos().top" [style.bottom.px]="pos().bottom">
        @if (t.term; as d) {
          <div class="t">{{ d.term }}</div>
          <div>{{ d.what }}</div>
          @if (d.use) { <div class="use"><b>{{ tx.howTo }}</b> {{ d.use }}</div> }
        }
        @if (t.note) { <div class="note">{{ tx.here }} {{ t.note }}</div> }
      </div>
    }
  `,
})
export class TipComponent {
  protected readonly tx = T;
  protected readonly tips = inject(TipService);
  private readonly win = inject(DOCUMENT).defaultView;
  protected readonly pos = computed(() => {
    const r = this.tips.tip()?.rect;
    const w = this.win?.innerWidth ?? 1200, h = this.win?.innerHeight ?? 800;
    if (!r) return { left: 0, top: null, bottom: null };
    const left = Math.max(8, Math.min(r.left, w - 350));
    return r.bottom + 160 > h ? { left, top: null, bottom: h - r.top + 6 } : { left, top: r.bottom + 6, bottom: null };
  });
}
