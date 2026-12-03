import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, signal, viewChild } from '@angular/core';
import { AuthService } from '../core/auth.service';
import type { GisButtonOptions } from '../core/gis';
import { LANG, dict } from '../core/i18n';

const T = dict({
  en: { loading: 'loading Google sign-in…', retry: 'retry', signingIn: 'signing in…' },
  ru: { loading: 'загрузка входа через Google…', retry: 'повторить', signingIn: 'вход…' },
});

/** Google's own "Sign in with Google" button. Loads Google Identity Services on first render. */
@Component({
  selector: 'app-google-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-flex; flex-direction: column; gap: 4px; min-height: 32px; }
    .err { color: var(--down); font-size: .75rem; }
  `,
  template: `
    <div #slot></div>
    @if (loading()) { <span class="muted">{{ t.loading }}</span> }
    @if (loadError(); as e) { <span class="err">{{ e }} <button type="button" (click)="render()">{{ t.retry }}</button></span> }
    @if (auth.busy()) { <span class="muted">{{ t.signingIn }}</span> }
    @if (auth.error(); as e) { <span class="err">{{ e }}</span> }
  `,
})
export class GoogleButtonComponent {
  protected readonly t = T;
  protected readonly auth = inject(AuthService);
  readonly size = input<GisButtonOptions['size']>('large');
  private readonly slot = viewChild.required<ElementRef<HTMLElement>>('slot');
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);

  constructor() {
    afterNextRender(() => void this.render());
  }

  protected async render(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const id = await this.auth.ensureGis();
      id.renderButton(this.slot().nativeElement, { type: 'standard', theme: 'filled_black', size: this.size(), text: 'signin_with', shape: 'pill', locale: LANG });
    } catch (e) {
      this.loadError.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.loading.set(false);
    }
  }
}
