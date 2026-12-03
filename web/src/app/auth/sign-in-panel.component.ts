import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { GoogleButtonComponent } from './google-button.component';
import { RU, dict } from '../core/i18n';

export const PUBLIC_PAGES: readonly { path: string; label: string; help: string }[] = dict<readonly { path: string; label: string; help: string }[]>({
  en: [
    { path: '/overview', label: 'Overview', help: 'Divine:Exalted and the market at a glance' },
    { path: '/market', label: 'Market', help: 'every exchange item, ranked and charted' },
    { path: '/uniques', label: 'Uniques', help: 'unique item prices' },
    { path: '/plan', label: 'Plan ahead', help: 'how items moved over past leagues' },
    { path: '/longterm', label: 'Long term', help: 'value across leagues' },
  ],
  ru: [
    { path: '/overview', label: 'Обзор', help: 'Divine:Exalted и рынок с одного взгляда' },
    { path: '/market', label: 'Рынок', help: 'все предметы биржи, с рейтингом и графиками' },
    { path: '/uniques', label: 'Уникальные', help: 'цены уникальных предметов' },
    { path: '/plan', label: 'План', help: 'как предметы двигались в прошлых лигах' },
    { path: '/longterm', label: 'Долгий срок', help: 'стоимость из лиги в лигу' },
  ],
});

const T = dict({
  en: {
    checking: 'checking sign-in…',
    notConfigured: 'sign-in not configured',
    noClient: ' This server has no Google client id set, so personal pages are unavailable.',
    public: 'Public, no account needed',
    signIn: 'Sign in',
    thisPage: 'this page',
  },
  ru: {
    checking: 'проверка входа…',
    notConfigured: 'вход не настроен',
    noClient: ' На этом сервере не задан Google client id, поэтому личные страницы недоступны.',
    public: 'Открыто для всех, без аккаунта',
    signIn: 'Вход',
    thisPage: 'эту страницу',
  },
});

/** Shown in place of a personal page when nobody is signed in. */
@Component({
  selector: 'app-sign-in-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GoogleButtonComponent],
  styles: `
    .signin { max-width: 760px; }
    .signin p { max-width: 70ch; }
    .btn-row { margin: 12px 0 14px; }
    ul { margin: 4px 0 0; padding-left: 1.2em; }
    li { margin: 2px 0; }
  `,
  template: `
    <section class="panel signin">
      <h1>{{ heading() }}</h1>
      @if (ru) {
        <p>Профиль, запасы в тайнике, привязка Telegram и уведомления принадлежат вашему аккаунту, поэтому, чтобы открыть
          {{ what() }}, войдите. Вход через Google; ничего никуда не публикуется.</p>
      } @else {
        <p>Your profile, stash holdings, Telegram link and notifications belong to your account, so
          {{ what() }} needs you to sign in. Sign-in is with Google; nothing is posted anywhere.</p>
      }
      <div class="btn-row">
        @if (!auth.configLoaded()) {
          <span class="muted">{{ t.checking }}</span>
        } @else if (auth.clientId()) {
          <app-google-button />
        } @else {
          <span class="badge warn">{{ t.notConfigured }}</span>
          <span class="muted">{{ t.noClient }}</span>
        }
      </div>
      <h3>{{ t.public }}</h3>
      <ul>
        @for (p of pages; track p.path) {
          <li><a [routerLink]="p.path">{{ p.label }}</a><span class="muted">&nbsp;— {{ p.help }}</span></li>
        }
      </ul>
    </section>
  `,
})
export class SignInPanelComponent {
  protected readonly auth = inject(AuthService);
  protected readonly t = T;
  protected readonly ru = RU;
  readonly heading = input(T.signIn);
  readonly what = input(T.thisPage);
  protected readonly pages = PUBLIC_PAGES;
}
