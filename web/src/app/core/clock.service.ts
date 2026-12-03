import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** Wall clock in unix seconds, ticking every 30 s, so "x min ago" labels stay fresh. */
@Injectable({ providedIn: 'root' })
export class ClockService {
  readonly now = signal(Math.floor(Date.now() / 1000));

  constructor() {
    const id = setInterval(() => this.now.set(Math.floor(Date.now() / 1000)), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
