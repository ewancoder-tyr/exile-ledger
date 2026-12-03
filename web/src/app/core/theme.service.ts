import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

export const THEME_KEY = 'exile-ledger.theme';
/** Browser chrome colour per theme (meta theme-color); matches --panel in styles.scss. */
export const THEME_COLOR: Record<Theme, string> = { dark: '#17130f', light: '#faf5ea' };

/**
 * Dark or light theme. Default follows prefers-color-scheme until the user picks one; the pick is kept in
 * localStorage. index.html runs the same logic inline before first paint, so the page never flashes.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly media = this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)') ?? null;
  private readonly stored = signal<Theme | null>(readStored(this.storage()));
  private readonly system = signal<Theme>(this.media?.matches ? 'light' : 'dark');

  /** The theme in effect. */
  readonly theme = signal<Theme>(this.stored() ?? this.system());

  constructor() {
    this.apply(this.theme());
    const onChange = (e: MediaQueryListEvent) => {
      this.system.set(e.matches ? 'light' : 'dark');
      if (this.stored() === null) this.set(this.system(), false);
    };
    this.media?.addEventListener?.('change', onChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener?.('change', onChange));
  }

  toggle(): void {
    this.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  set(t: Theme, persist = true): void {
    if (persist) {
      this.stored.set(t);
      try { this.storage()?.setItem(THEME_KEY, t); } catch { /* storage blocked */ }
    }
    this.apply(t); // attribute first: charts read the CSS variables when the signal changes
    this.theme.set(t);
  }

  private apply(t: Theme): void {
    const root = this.doc.documentElement;
    root.dataset['theme'] = t;
    root.style.colorScheme = t;
    this.doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[t]);
  }

  private storage(): Storage | null {
    try { return this.doc.defaultView?.localStorage ?? null; } catch { return null; }
  }
}

function readStored(s: Storage | null): Theme | null {
  try {
    const v = s?.getItem(THEME_KEY);
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
}
