import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';

/** compact: the analytical desktop view (small text, everything on one screen). comfort: larger text, roomier, one column. */
export type Density = 'compact' | 'comfort';

export const DENSITY_KEY = 'exile-ledger.density';
/** Below this width the comfort view is the default (phones), until the user picks one. */
export const NARROW_PX = 760;
/** How much bigger the comfort view draws things that are sized in px, such as chart text and chart height. */
export const COMFORT_SCALE = 1.3;

/**
 * View density. The pick is kept in localStorage; without one, narrow screens get comfort and the rest compact.
 * index.html runs the same logic inline before first paint. Styles key off :root[data-density].
 */
@Injectable({ providedIn: 'root' })
export class DensityService {
  private readonly doc = inject(DOCUMENT);

  readonly density = signal<Density>(readStored(this.storage()) ?? (this.narrow() ? 'comfort' : 'compact'));
  /** Multiplier for px sizes that CSS cannot scale (chart canvas text and height). */
  readonly scale = computed(() => (this.density() === 'comfort' ? COMFORT_SCALE : 1));

  constructor() {
    this.apply(this.density());
  }

  toggle(): void {
    this.set(this.density() === 'compact' ? 'comfort' : 'compact');
  }

  set(d: Density): void {
    try { this.storage()?.setItem(DENSITY_KEY, d); } catch { /* storage blocked */ }
    this.apply(d); // attribute first: charts measure their container when the signal changes
    this.density.set(d);
  }

  private apply(d: Density): void {
    this.doc.documentElement.dataset['density'] = d;
  }

  private narrow(): boolean {
    const w = this.doc.defaultView?.innerWidth;
    return typeof w === 'number' && w > 0 && w < NARROW_PX;
  }

  private storage(): Storage | null {
    try { return this.doc.defaultView?.localStorage ?? null; } catch { return null; }
  }
}

function readStored(s: Storage | null): Density | null {
  try {
    const v = s?.getItem(DENSITY_KEY);
    return v === 'compact' || v === 'comfort' ? v : null;
  } catch {
    return null;
  }
}
