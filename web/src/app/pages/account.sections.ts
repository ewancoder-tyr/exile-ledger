import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { ApiError, ApiService } from '../api/api.service';
import type { PushSubscriptionDto, SessionDto } from '../api/types';
import { AuthService } from '../core/auth.service';
import { ClockService } from '../core/clock.service';
import { fmtDuration, fmtTime } from '../core/format';
import { TermDirective } from '../help/tip';
import { LoadStateComponent } from '../shared/load-state.component';
import { dict, plural } from '../core/i18n';

const T = dict({
  en: {
    account: 'Account',
    signedInAs: 'Signed in as',
    noName: '(no name)',
    signInDisabled: 'sign-in disabled on this server',
    signOut: 'Sign out',
    localMode: 'The server runs in local mode (no Google sign-in): every request acts as the single local user.',
    browsers: 'Signed-in browsers',
    noSessions: 'No sessions.',
    thBrowser: 'Browser',
    thSignedIn: 'Signed in',
    thLastSeen: 'Last seen',
    unknownBrowser: 'unknown browser',
    thisBrowser: 'this browser',
    signOutLower: 'sign out',
    revoke: 'revoke',
    revokeHelp: 'Revoking signs that browser out at its next request.',
    deleteAccount: 'Delete account…',
    confirmAria: 'Confirm account deletion',
    confirmQ: 'Delete your account and everything stored for it?',
    confirmText: 'This removes your profile and plan, your stash holdings, your Telegram chat link, notification subscriptions and every signed-in browser. It cannot be undone. Market data is not affected. You can sign in again later to start fresh.',
    deleting: 'deleting…',
    yesDelete: 'Yes, delete everything',
    cancel: 'Cancel',
    noBot: 'This server runs no Telegram bot, so alerts cannot go to Telegram.',
    linked: 'Linked',
    to: 'to',
    unlinkAll: 'Unlink all chats',
    linkedHelp: 'The bot sends your alerts to every chat you linked and answers your commands there for your account.',
    notLinkedHelp: 'Link a private chat with the bot, or a group you share with friends, to get alerts there and use its commands for your account. In a group each person links themselves; the bot answers everyone with their own account, and the group sees the replies.',
    langPre: 'Send',
    langOr: 'or',
    langPost: ' to switch the language of its replies and alerts; the flags in the header set it too.',
    unitPre: 'Send', unitPost: ' to count its prices and advice in Exalts or Divines; "Count in" in the context bar sets it too.',
    expired: 'The code expired. Get a new one.',
    newCode: 'Get a new code',
    sendTo: 'Send this to',
    theBot: 'the bot',
    copied: 'copied',
    copy: 'copy',
    inGroup: 'In a group, mention the bot:',
    expiresIn: (t: string) => `The code works once and expires in ${t} (10 minutes from when you asked).`,
    sentCheck: 'I sent it: check',
    linkAnother: 'Link another chat',
    linkChat: 'Link a chat',
    copyFailed: 'Could not copy: select the text and copy it by hand.',
    notifications: 'Notifications',
    noSw: 'Notifications work in the installed / production build: this one runs without the service worker (development mode, or a browser without service-worker support).',
    blocked: 'Notifications are blocked for this site in the browser. Allow them in the site settings, then come back.',
    onDevice: 'On for this device',
    turnOff: 'Turn off',
    offDevice: 'Off for this device',
    turnOn: 'Turn on',
    sendTest: 'Send test',
    pushHelp: 'Alerts arrive as system notifications, even when the tab is closed. Turn them on in each browser or phone you want them on; installing the app (browser menu → Install) works best on phones. The test goes to every device you turned on.',
    nowOn: 'Notifications are on for this device.',
    nowOff: 'Notifications are off for this device.',
    noDevice: 'No device has notifications on yet: turn them on first.',
    sentTo: (n: number) => `Sent to ${n} device${n === 1 ? '' : 's'}.`,
  },
  ru: {
    account: 'Аккаунт',
    signedInAs: 'Вы вошли как',
    noName: '(без имени)',
    signInDisabled: 'вход на этом сервере отключён',
    signOut: 'Выйти',
    localMode: 'Сервер работает в локальном режиме (без входа через Google): каждый запрос выполняется от имени единственного локального пользователя.',
    browsers: 'Браузеры, где вы вошли',
    noSessions: 'Сеансов нет.',
    thBrowser: 'Браузер',
    thSignedIn: 'Вход',
    thLastSeen: 'Последняя активность',
    unknownBrowser: 'неизвестный браузер',
    thisBrowser: 'этот браузер',
    signOutLower: 'выйти',
    revoke: 'отозвать',
    revokeHelp: 'Отзыв выводит этот браузер из аккаунта при его следующем запросе.',
    deleteAccount: 'Удалить аккаунт…',
    confirmAria: 'Подтвердите удаление аккаунта',
    confirmQ: 'Удалить аккаунт и всё, что для него хранится?',
    confirmText: 'Будут удалены ваш профиль и план, запасы тайника, привязка чата Telegram, подписки на уведомления и все браузеры, где вы вошли. Это нельзя отменить. Рыночные данные не затрагиваются. Позже можно войти снова и начать с нуля.',
    deleting: 'удаление…',
    yesDelete: 'Да, удалить всё',
    cancel: 'Отмена',
    noBot: 'На этом сервере нет Telegram-бота, поэтому оповещения в Telegram не придут.',
    linked: 'Привязан',
    to: 'к',
    unlinkAll: 'Отвязать все чаты',
    linkedHelp: 'Бот присылает ваши оповещения во все привязанные чаты и отвечает там на ваши команды от имени вашего аккаунта.',
    notLinkedHelp: 'Привяжите личный чат с ботом или группу с друзьями, чтобы получать туда оповещения и пользоваться командами бота для своего аккаунта. В группе каждый привязывается сам; бот отвечает каждому по его аккаунту, а группа видит ответы.',
    langPre: 'Отправьте',
    langOr: 'или',
    langPost: ', чтобы сменить язык ответов и оповещений; флаги в шапке сайта тоже его меняют.',
    unitPre: 'Отправьте', unitPost: ', чтобы цены и советы считались в Exalted или Divine; «Считать в» в панели контекста тоже это меняет.',
    expired: 'Срок кода истёк. Получите новый.',
    newCode: 'Получить новый код',
    sendTo: 'Отправьте это',
    theBot: 'боту',
    copied: 'скопировано',
    copy: 'копировать',
    inGroup: 'В группе упомяните бота:',
    expiresIn: (t) => `Код одноразовый и истекает через ${t} (10 минут с момента запроса).`,
    sentCheck: 'Отправлено: проверить',
    linkAnother: 'Привязать ещё чат',
    linkChat: 'Привязать чат',
    copyFailed: 'Не удалось скопировать: выделите текст и скопируйте вручную.',
    notifications: 'Уведомления',
    noSw: 'Уведомления работают в установленной / рабочей сборке: эта запущена без service worker (режим разработки или браузер без поддержки service worker).',
    blocked: 'Уведомления для этого сайта заблокированы в браузере. Разрешите их в настройках сайта и вернитесь.',
    onDevice: 'Включены на этом устройстве',
    turnOff: 'Выключить',
    offDevice: 'Выключены на этом устройстве',
    turnOn: 'Включить',
    sendTest: 'Отправить тест',
    pushHelp: 'Оповещения приходят как системные уведомления, даже когда вкладка закрыта. Включите их в каждом браузере или телефоне, где они нужны; на телефонах лучше всего установить приложение (меню браузера → Установить). Тест уходит на все устройства, где они включены.',
    nowOn: 'Уведомления на этом устройстве включены.',
    nowOff: 'Уведомления на этом устройстве выключены.',
    noDevice: 'Уведомления пока не включены ни на одном устройстве: сначала включите их.',
    sentTo: (n) => `Отправлено на ${n} ${plural(n, 'устройство', 'устройства', 'устройств')}.`,
  },
});

// Settings sections that belong to the account rather than to the advice profile.

const SECTION_STYLES = `
  .row { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin: 6px 0; }
  .help { font-size: .75rem; color: var(--muted); max-width: 75ch; }
  .ok { color: var(--up); }
  .err { color: var(--down); }
  button.danger { border-color: var(--down); color: var(--down); }
  button.primary { border-color: var(--accent); color: var(--accent); }
  code { font: .8125rem var(--mono); background: var(--panel-2); border: 1px solid var(--border); border-radius: 4px; padding: 2px 8px; }
`;

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.detail || e.message;
  return e instanceof Error ? e.message : String(e);
}

/** Name, signed-in browsers (revocable), sign out, delete account. */
@Component({
  selector: 'app-account-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadStateComponent],
  styles: SECTION_STYLES + `
    .confirm { border: 1px solid var(--down); border-radius: 6px; padding: 10px 12px; margin-top: 8px; background: var(--danger-bg); max-width: 75ch; }
  `,
  template: `
    <section class="panel" data-help="settings.account">
      <h2>{{ t.account }}</h2>
      <div class="row">
        <span class="muted">{{ t.signedInAs }}</span> <strong>{{ auth.name() || t.noName }}</strong>
        @if (auth.authDisabled()) {
          <span class="badge info">{{ t.signInDisabled }}</span>
        } @else {
          <button type="button" (click)="auth.signOut()" [disabled]="auth.busy()">{{ t.signOut }}</button>
        }
      </div>
      @if (auth.authDisabled()) {
        <p class="help">{{ t.localMode }}</p>
      } @else {
        <h3 style="margin-top: 10px">{{ t.browsers }}</h3>
        <app-load-state [res]="sessions" [empty]="!list().length" [emptyText]="t.noSessions"><ng-template>
          <table class="grid">
            <thead><tr><th>{{ t.thBrowser }}</th><th>{{ t.thSignedIn }}</th><th>{{ t.thLastSeen }}</th><th></th></tr></thead>
            <tbody>
              @for (s of list(); track s.id) {
                <tr>
                  <td>{{ s.label || t.unknownBrowser }} @if (s.current) { <span class="badge info">{{ t.thisBrowser }}</span> }</td>
                  <td class="mono">{{ time(s.createdAt) }}</td>
                  <td class="mono">{{ time(s.lastSeenAt) }}</td>
                  <td><button type="button" (click)="revoke(s)" [disabled]="busy()">{{ s.current ? t.signOutLower : t.revoke }}</button></td>
                </tr>
              }
            </tbody>
          </table>
        </ng-template></app-load-state>
        <p class="help">{{ t.revokeHelp }}</p>

        <div class="row" style="margin-top: 12px">
          @if (!confirming()) {
            <button type="button" class="danger" (click)="confirming.set(true)">{{ t.deleteAccount }}</button>
          }
        </div>
        @if (confirming()) {
          <div class="confirm" role="alertdialog" [attr.aria-label]="t.confirmAria">
            <p><strong>{{ t.confirmQ }}</strong></p>
            <p>{{ t.confirmText }}</p>
            <div class="row">
              <button type="button" class="danger" (click)="deleteAccount()" [disabled]="busy()">{{ busy() ? t.deleting : t.yesDelete }}</button>
              <button type="button" (click)="confirming.set(false)" [disabled]="busy()">{{ t.cancel }}</button>
            </div>
          </div>
        }
      }
      @if (error(); as e) { <p class="err">{{ e }}</p> }
      @if (auth.error(); as e) { <p class="err">{{ e }}</p> }
    </section>
  `,
})
export class AccountSection {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly clock = inject(ClockService);
  protected readonly auth = inject(AuthService);
  protected readonly t = T;

  protected readonly sessions = resource({
    params: () => (this.auth.authDisabled() ? undefined : true),
    loader: ({ abortSignal }) => this.api.sessions(abortSignal),
  });
  protected readonly list = computed(() => (this.sessions.hasValue() ? this.sessions.value() : []));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirming = signal(false);

  protected time(t: number): string { return fmtTime(t, this.clock.now()); }

  protected async revoke(s: SessionDto): Promise<void> {
    await this.run(async () => {
      await this.api.revokeSession(s.id);
      if (s.current) this.auth.signedOutLocally();
      else this.sessions.reload();
    });
  }

  protected async deleteAccount(): Promise<void> {
    const ok = await this.run(() => this.api.deleteAccount());
    if (!ok) return;
    this.confirming.set(false);
    this.auth.signedOutLocally();
    await this.router.navigate(['/']);
  }

  private async run(f: () => Promise<void>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await f();
      return true;
    } catch (e) {
      this.error.set(errText(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}

/** Link a Telegram chat with a one-time code sent to the bot. */
@Component({
  selector: 'app-telegram-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadStateComponent, TermDirective],
  styles: SECTION_STYLES,
  template: `
    <section class="panel" data-help="settings.telegram">
      <h2 appTerm="telegram">Telegram</h2>
      <app-load-state [res]="status"><ng-template>
        @let s = status.value()!;
        @if (!s.available) {
          <p class="muted">{{ t.noBot }}</p>
        } @else {
          @if (s.linked) {
            <div class="row">
              <span class="ok">{{ t.linked }}</span>
              @if (s.botUsername) { <span class="muted">{{ t.to }} <a [href]="botUrl(s.botUsername)" target="_blank" rel="noopener">&#64;{{ s.botUsername }}</a></span> }
              <button type="button" (click)="unlink()" [disabled]="busy()">{{ t.unlinkAll }}</button>
            </div>
            <p class="help">{{ t.linkedHelp }}</p>
          } @else {
            <p class="help">{{ t.notLinkedHelp }}</p>
          }
          <p class="help lang">{{ t.langPre }} <code>/lang ru</code> {{ t.langOr }} <code>/lang en</code>{{ t.langPost }}</p>
          <p class="help lang">{{ t.unitPre }} <code>/unit ex</code> {{ t.langOr }} <code>/unit div</code>{{ t.unitPost }}</p>
          @if (link(); as l) {
            @if (expired()) {
              <p class="err">{{ t.expired }}</p>
              <div class="row"><button type="button" class="primary" (click)="getCode()" [disabled]="busy()">{{ t.newCode }}</button></div>
            } @else {
              <div class="row">
                <span>{{ t.sendTo }}
                  @if (l.bot) { <a [href]="botUrl(l.bot)" target="_blank" rel="noopener">&#64;{{ l.bot }}</a> } @else { {{ t.theBot }} }:</span>
                <code class="cmd">{{ cmd(l.code) }}</code>
                <button type="button" (click)="copy(cmd(l.code))">{{ copied() === cmd(l.code) ? t.copied : t.copy }}</button>
              </div>
              <div class="row">
                <span class="muted">{{ t.inGroup }}</span>
                <code class="cmd-group">{{ groupCmd(l) }}</code>
                <button type="button" (click)="copy(groupCmd(l))">{{ copied() === groupCmd(l) ? t.copied : t.copy }}</button>
              </div>
              <div class="row">
                <span class="muted">{{ t.expiresIn(remaining()) }}</span>
                <button type="button" (click)="sent()">{{ t.sentCheck }}</button>
              </div>
            }
          } @else {
            <div class="row"><button type="button" [class.primary]="!s.linked" (click)="getCode()" [disabled]="busy()">{{ s.linked ? t.linkAnother : t.linkChat }}</button></div>
          }
        }
      </ng-template></app-load-state>
      @if (error(); as e) { <p class="err">{{ e }}</p> }
    </section>
  `,
})
export class TelegramSection {
  private readonly api = inject(ApiService);
  private readonly clock = inject(ClockService);
  protected readonly t = T;

  protected readonly status = resource({ loader: ({ abortSignal }) => this.api.telegram(abortSignal) });
  protected readonly link = signal<{ code: string; bot: string | null; expiresAt: number } | null>(null);
  protected readonly expired = computed(() => {
    const l = this.link();
    return l !== null && this.clock.now() >= l.expiresAt;
  });
  protected readonly remaining = computed(() => fmtDuration(Math.max(60, (this.link()?.expiresAt ?? 0) - this.clock.now())));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly copied = signal<string | null>(null);

  protected cmd(code: string): string { return `/link ${code}`; }
  protected groupCmd(l: { code: string; bot: string | null }): string { return `/link@${l.bot ?? '<bot>'} ${l.code}`; }
  protected botUrl(bot: string): string { return `https://t.me/${encodeURIComponent(bot)}`; }

  protected async getCode(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await this.api.telegramLink();
      const bot = r.botUsername ?? (this.status.hasValue() ? this.status.value().botUsername : null);
      this.link.set({ code: r.code, bot, expiresAt: Math.floor(Date.now() / 1000) + r.expiresInSeconds });
      this.copied.set(null);
    } catch (e) {
      this.error.set(errText(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** A code works once: after sending it, drop it and re-read the status. */
  protected sent(): void {
    this.link.set(null);
    this.status.reload();
  }

  protected async unlink(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.telegramUnlink();
      this.link.set(null);
      this.status.reload();
    } catch (e) {
      this.error.set(errText(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(text);
    } catch {
      this.error.set(T.copyFailed);
    }
  }
}

/** Web push on this device, through the Angular service worker. */
@Component({
  selector: 'app-push-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TermDirective],
  styles: SECTION_STYLES,
  template: `
    <section class="panel" data-help="settings.push">
      <h2 appTerm="push">{{ t.notifications }}</h2>
      @if (!swPush.isEnabled) {
        <p class="muted">{{ t.noSw }}</p>
      } @else if (permission() === 'denied') {
        <p class="err">{{ t.blocked }}</p>
      } @else {
        <div class="row">
          @if (subscription()) {
            <span class="ok">{{ t.onDevice }}</span>
            <button type="button" (click)="disable()" [disabled]="busy()">{{ t.turnOff }}</button>
          } @else {
            <span class="muted">{{ t.offDevice }}</span>
            <button type="button" class="primary" (click)="enable()" [disabled]="busy()">{{ t.turnOn }}</button>
          }
          <button type="button" (click)="test()" [disabled]="busy()">{{ t.sendTest }}</button>
        </div>
        <p class="help">{{ t.pushHelp }}</p>
      }
      @if (msg(); as m) { <p [class]="m.ok ? 'ok' : 'err'">{{ m.text }}</p> }
    </section>
  `,
})
export class PushSection {
  private readonly api = inject(ApiService);
  protected readonly swPush = inject(SwPush);
  protected readonly t = T;

  protected readonly subscription = toSignal(this.swPush.subscription, { initialValue: null });
  protected readonly permission = signal<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  protected readonly busy = signal(false);
  protected readonly msg = signal<{ ok: boolean; text: string } | null>(null);

  protected async enable(): Promise<void> {
    await this.run(async () => {
      const { publicKey } = await this.api.pushKey();
      const sub = await this.swPush.requestSubscription({ serverPublicKey: publicKey });
      await this.api.pushSubscribe(toDto(sub));
      return T.nowOn;
    });
  }

  protected async disable(): Promise<void> {
    const sub = this.subscription();
    if (!sub) return;
    await this.run(async () => {
      await this.api.pushUnsubscribe(toDto(sub));
      await this.swPush.unsubscribe();
      return T.nowOff;
    });
  }

  protected async test(): Promise<void> {
    await this.run(async () => {
      const { delivered } = await this.api.pushTest();
      if (delivered === 0) throw new Error(T.noDevice);
      return T.sentTo(delivered);
    });
  }

  private async run(f: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    this.msg.set(null);
    try {
      this.msg.set({ ok: true, text: await f() });
    } catch (e) {
      this.msg.set({ ok: false, text: errText(e) });
    } finally {
      this.busy.set(false);
      if (typeof Notification !== 'undefined') this.permission.set(Notification.permission);
    }
  }
}

/** Endpoint and keys of a browser push subscription, as the server stores them. */
export function toDto(sub: PushSubscription): PushSubscriptionDto {
  const keys = sub.toJSON().keys ?? {};
  return { endpoint: sub.endpoint, p256dh: keys['p256dh'] ?? '', auth: keys['auth'] ?? '' };
}
