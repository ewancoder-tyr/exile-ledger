import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { GoogleButtonComponent } from './google-button.component';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    signedInAs: (name: string) => `Signed in as ${name} — account settings`,
    signOut: 'sign out',
    notConfiguredTip: 'The server has no Google client id configured',
    notConfigured: 'sign-in not configured',
    signIn: 'Sign in',
    perAccount: 'Profile, stash, Telegram and notifications are per account. Market pages stay public.',
    signedIn: 'signed in',
  },
  ru: {
    signedInAs: (name) => `Вы вошли как ${name} — настройки аккаунта`,
    signOut: 'выйти',
    notConfiguredTip: 'На сервере не задан Google client id',
    notConfigured: 'вход не настроен',
    signIn: 'Войти',
    perAccount: 'Профиль, тайник, Telegram и уведомления привязаны к аккаунту. Страницы рынка остаются открытыми для всех.',
    signedIn: 'вход выполнен',
  },
});

/** Header: "Sign in" (opens Google's button; GIS loads only then), or the account name and "sign out". */
@Component({
  selector: 'app-account-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GoogleButtonComponent],
  styles: `
    :host { position: relative; display: inline-flex; gap: 8px; align-items: center; }
    .pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 20; background: var(--panel); border: 1px solid var(--border);
      border-radius: 6px; padding: 10px 12px; min-width: 240px; box-shadow: 0 6px 20px var(--shadow); }
    .name { color: var(--text); max-width: 16ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `,
  template: `
    @if (!auth.ready()) {
      <span class="muted">…</span>
    } @else if (auth.signedIn()) {
      <a class="name" routerLink="/settings" [title]="t.signedInAs(label())">{{ label() }}</a>
      @if (!auth.authDisabled()) {
        <button type="button" (click)="signOut()" [disabled]="auth.busy()">{{ t.signOut }}</button>
      }
    } @else if (auth.configLoaded() && !auth.clientId()) {
      <span class="muted" [title]="t.notConfiguredTip">{{ t.notConfigured }}</span>
    } @else {
      <button type="button" (click)="open.set(!open())" [attr.aria-expanded]="open()">{{ t.signIn }}</button>
      @if (open()) {
        <div class="pop">
          <p class="muted">{{ t.perAccount }}</p>
          <app-google-button size="medium" />
        </div>
      }
    }
  `,
})
export class AccountWidgetComponent {
  protected readonly t = T;
  protected readonly auth = inject(AuthService);
  protected readonly open = signal(false);
  protected readonly label = computed(() => this.auth.name() || T.signedIn);

  protected async signOut(): Promise<void> {
    this.open.set(false); // the popover belongs to the signed-out state; start it closed next time
    await this.auth.signOut();
  }
}
