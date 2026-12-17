import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../api/api.service';
import type { LookupHitDto } from '../api/types';
import { ViewService } from '../core/view.service';
import { searchTerms } from '../core/search';
import { FORMAT_PIPES } from '../core/pipes';
import { dict } from '../core/i18n';
import { U } from '../core/unit';

const T = dict({
  en: {
    ph: 'Find anything…  ( / )',
    bigPh: 'Currency, unique, base… or paste an item (Ctrl+C in game)',
    label: 'Find anything',
    kind: { currency: 'currency', unique: 'unique', base: 'base' } as Record<string, string>,
    ilvl: (n: number) => `ilvl ${n}+`,
    search: (q: string) => `Search for “${q}”`,
  },
  ru: {
    ph: 'Найти что угодно…  ( / )',
    bigPh: 'Валюта, уникальный предмет, база… или вставьте предмет (Ctrl+C в игре)',
    label: 'Найти что угодно',
    kind: { currency: 'валюта', unique: 'уникальный', base: 'база' },
    ilvl: (n) => `ур. ${n}+`,
    search: (q) => `Искать «${q}»`,
  },
});

/** Suggestions for typed text, best first: exact name, name prefix, name contains it, every word in the name, every word in
 *  name, base or group; ties to what has a price, then the higher price. The server ranks a submitted search the same way. */
export function rankHits(index: readonly LookupHitDto[], q: string, limit = 10): LookupHitDto[] {
  const text = q.trim().toLowerCase();
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const score = (h: LookupHitDto): number => {
    const name = h.name.toLowerCase();
    if (name === text) return 100;
    if (name.startsWith(text)) return 80;
    if (name.includes(text)) return 70;
    if (terms.every((t) => name.includes(t))) return 60;
    const hay = `${name} ${h.baseType ?? ''} ${h.group}`.toLowerCase();
    return terms.every((t) => hay.includes(t)) ? 40 : 0;
  };
  return index.map((h) => ({ h, s: score(h) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || Number(b.h.priceDiv !== null) - Number(a.h.priceDiv !== null) || (b.h.priceDiv ?? 0) - (a.h.priceDiv ?? 0))
    .slice(0, limit).map((x) => x.h);
}

/** Verdict code → the tag class Decide uses. */
const VERDICT_CLS: Record<string, string> = { Buy: 'buy', SellNow: 'sell', SellLater: 'hold', Store: 'store', Check: 'check', Vendor: 'vendor' };

/**
 * One search box for everything: type part of a name and pick a suggestion, press Enter to search, or paste an item copied in
 * game (Ctrl+C), which searches at once. Every choice opens the Find page. `big` is the Find page's own hero box.
 */
@Component({
  selector: 'app-lookup-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [...FORMAT_PIPES],
  host: { '[class.big]': 'big()', '(document:keydown./)': 'focusFromKey($event)' },
  template: `
    <input type="search" [placeholder]="big() ? t.bigPh : t.ph" [attr.aria-label]="t.label" [value]="q()" autocomplete="off" spellcheck="false"
      [attr.autofocus]="big() ? '' : null" (input)="onInput($event)" (keydown)="onKey($event)" (paste)="onPaste($event)"
      (focus)="open.set(true)" (blur)="close()" />
    @if (open() && q().trim()) {
      <ul class="hits" role="listbox">
        @for (h of hits(); track h.key; let i = $index) {
          <li role="option" [class.on]="i === cursor()" (mousedown)="go(h)" (mouseenter)="cursor.set(i)">
            @if (h.icon) { <img [src]="h.icon" alt="" /> } @else { <span class="noicon"></span> }
            <span class="n">{{ h.name }}</span>
            <span class="muted sub">{{ sub(h) }}</span>
            <span class="kind">{{ t.kind[h.kind] ?? h.kind }}</span>
            <span [class]="'v ' + cls(h.decision)">{{ h.label }}</span>
            <span class="num muted">@if (h.priceDiv !== null) { {{ h.priceDiv | price }} {{ u }} }</span>
          </li>
        }
        <li role="option" class="all" [class.on]="cursor() === hits().length" (mousedown)="submit()" (mouseenter)="cursor.set(hits().length)">
          {{ t.search(q().trim()) }} ↵</li>
      </ul>
    }
  `,
  styles: `
    :host { position: relative; display: inline-block; }
    input { width: 220px; }
    :host(.big) { display: block; width: 100%; }
    :host(.big) input { width: 100%; box-sizing: border-box; font-size: 1.125rem; padding: 12px 16px; border-radius: 8px; }
    .hits { position: absolute; z-index: 50; right: 0; top: 100%; margin: 2px 0 0; padding: 0; list-style: none; min-width: 460px;
      max-height: 460px; overflow: auto; background: var(--panel-2); border: 1px solid var(--border); border-radius: 4px; }
    :host(.big) .hits { left: 0; right: 0; min-width: 0; }
    li { display: flex; gap: 8px; align-items: center; padding: 4px 8px; cursor: pointer; white-space: nowrap; }
    li.on { background: var(--panel); }
    li.all { color: var(--accent); border-top: 1px solid var(--border); }
    li img, li .noicon { width: 20px; height: 20px; object-fit: contain; flex: none; }
    li .sub { overflow: hidden; text-overflow: ellipsis; }
    li .kind { font: .625rem var(--mono); color: var(--muted); margin-left: auto; }
    li .num { min-width: 70px; text-align: right; }
    .v { font: .6875rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--border); color: var(--muted); }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); }
    .v.check { color: var(--warn); border-color: var(--warn); }
  `,
})
export class LookupSearchComponent {
  protected readonly t = T;
  protected readonly u = U;
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly view = inject(ViewService);
  /** The Find page's large box (the header has the small one). */
  readonly big = input(false);

  protected readonly q = signal('');
  protected readonly open = signal(false);
  protected readonly cursor = signal(0);

  private readonly index = resource({
    params: () => (this.open() || this.q() ? this.view.key() : undefined),
    loader: ({ abortSignal }) => this.api.lookupIndex(abortSignal),
  });
  protected readonly hits = computed(() => rankHits(this.index.hasValue() ? this.index.value() : [], this.q()));

  protected sub(h: LookupHitDto): string {
    if (h.kind === 'base') return h.itemLevel ? `${h.group} · ${T.ilvl(h.itemLevel)}` : h.group;
    return h.kind === 'unique' ? h.baseType ?? h.group : h.group;
  }
  protected cls(d: string): string { return VERDICT_CLS[d] ?? ''; }

  protected onInput(e: Event): void {
    this.q.set((e.target as HTMLInputElement).value);
    this.cursor.set(0);
    this.open.set(true);
  }

  /** A text input drops line breaks, so an item copied in game is read from the clipboard and searched at once. */
  protected onPaste(e: ClipboardEvent): void {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!/\r?\n/.test(text.trim())) return;
    e.preventDefault();
    this.navigate({ q: text });
    (e.target as HTMLInputElement).blur();
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.hits().length + 1;
    if (e.key === 'ArrowDown') { this.cursor.set((this.cursor() + 1) % n); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { this.cursor.set((this.cursor() - 1 + n) % n); e.preventDefault(); }
    else if (e.key === 'Enter') {
      const h = this.hits()[this.cursor()];
      if (h) this.go(h); else this.submit();
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Escape') { this.q.set(''); (e.target as HTMLInputElement).blur(); }
  }

  protected go(h: LookupHitDto): void { this.navigate({ k: h.key }); }
  protected submit(): void { if (this.q().trim()) this.navigate({ q: this.q().trim() }); }

  private navigate(p: { k?: string; q?: string }): void {
    // Only an explicitly picked league or span travels in the URL; automatic stays automatic.
    void this.router.navigate(['/find'], { queryParams: { ...this.view.q(), ...p } });
    this.q.set('');
    this.open.set(false);
  }

  protected close(): void {
    setTimeout(() => this.open.set(false), 0);
  }

  protected focusFromKey(e: Event): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    e.preventDefault();
    // The Find page's big box wins over the header's.
    const box = document.querySelector('app-lookup-search.big input') ?? document.querySelector('app-lookup-search input');
    (box as HTMLInputElement | null)?.focus();
  }
}
