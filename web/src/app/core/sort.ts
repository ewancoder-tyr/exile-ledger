import { signal, computed, Signal } from '@angular/core';

export type SortDir = 'asc' | 'desc';
export type Accessor<T> = (row: T) => number | string | null | undefined;

/** Stable sort by an accessor; nulls and non-finite numbers always go last. */
export function sortRows<T>(rows: readonly T[], get: Accessor<T>, dir: SortDir): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i, v: get(r) }))
    .sort((a, b) => {
      const an = a.v === null || a.v === undefined || (typeof a.v === 'number' && !Number.isFinite(a.v));
      const bn = b.v === null || b.v === undefined || (typeof b.v === 'number' && !Number.isFinite(b.v));
      if (an || bn) return an === bn ? a.i - b.i : an ? 1 : -1;
      const c = typeof a.v === 'string' || typeof b.v === 'string'
        ? String(a.v).localeCompare(String(b.v))
        : (a.v as number) - (b.v as number);
      return c !== 0 ? c * sign : a.i - b.i;
    })
    .map((x) => x.r);
}

/** Small sort-state helper for tables: column key + direction, toggled by header clicks. */
export class SortState<K extends string> {
  readonly key;
  readonly dir;
  constructor(initialKey: K, initialDir: SortDir = 'desc') {
    this.key = signal<K>(initialKey);
    this.dir = signal<SortDir>(initialDir);
  }

  toggle(key: K, defaultDir: SortDir = 'desc'): void {
    if (this.key() === key) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else { this.key.set(key); this.dir.set(defaultDir); }
  }

  indicator(key: K): string {
    return this.key() !== key ? '' : this.dir() === 'asc' ? '▲' : '▼';
  }

  apply<T>(rows: Signal<readonly T[]>, accessors: Record<K, Accessor<T>>): Signal<T[]> {
    return computed(() => sortRows(rows(), accessors[this.key()], this.dir()));
  }
}
