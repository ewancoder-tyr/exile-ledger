import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/**
 * New app versions: the service worker keeps running the cached version until told otherwise, so check for a new one
 * every minute and when the tab comes back into view, and say so when it is downloaded. Reloading switches to it.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly sw = inject(SwUpdate);
  /** A newer version is downloaded and waiting for a reload. */
  readonly ready = signal(false);

  constructor() {
    if (!this.sw.isEnabled) return;
    const sub = this.sw.versionUpdates.subscribe((e) => {
      if (e.type === 'VERSION_READY') this.ready.set(true);
    });
    const check = () => { this.sw.checkForUpdate().catch(() => { /* offline: try again later */ }); };
    const timer = setInterval(check, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  /** Switch to the new version: activate it, then reload the page. */
  async reload(): Promise<void> {
    try { if (this.sw.isEnabled) await this.sw.activateUpdate(); } finally { document.location.reload(); }
  }
}
