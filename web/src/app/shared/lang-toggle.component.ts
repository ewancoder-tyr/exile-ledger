import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { ApiService } from '../api/api.service';
import { AuthService } from '../core/auth.service';
import { LANG, LANG_PICKED, type Lang, setLang } from '../core/i18n';

/**
 * Header language switch: two flags, English (default) and Russian. Switching reloads the page so every server answer
 * comes back in the new language. A signed-in account also stores the pick, for Telegram and push messages.
 */
@Component({
  selector: 'app-lang-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-flex; gap: 2px; align-items: center; }
    button { display: inline-flex; padding: 3px; border: 1px solid transparent; border-radius: 4px; background: none; cursor: pointer;
      opacity: .45; filter: saturate(.6); line-height: 0; }
    button:hover { opacity: .85; filter: none; }
    button.on { opacity: 1; filter: none; border-color: var(--border); cursor: default; }
    svg { width: 21px; height: 14px; border-radius: 2px; box-shadow: 0 0 0 1px rgba(0, 0, 0, .25); }
  `,
  template: `
    <button type="button" [class.on]="lang === 'en'" [attr.aria-pressed]="lang === 'en'" (click)="pick('en')"
      title="English" aria-label="English">
      <svg viewBox="0 0 60 30" aria-hidden="true">
        <clipPath id="lt-s"><path d="M0,0 v30 h60 v-30 z" /></clipPath>
        <clipPath id="lt-t"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" /></clipPath>
        <g clip-path="url(#lt-s)">
          <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
          <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6" />
          <path d="M0,0 L60,30 M60,0 L0,30" clip-path="url(#lt-t)" stroke="#C8102E" stroke-width="4" />
          <path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10" />
          <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6" />
        </g>
      </svg>
    </button>
    <button type="button" [class.on]="lang === 'ru'" [attr.aria-pressed]="lang === 'ru'" (click)="pick('ru')"
      title="Русский" aria-label="Русский">
      <svg viewBox="0 0 9 6" aria-hidden="true">
        <rect width="9" height="2" fill="#fff" />
        <rect y="2" width="9" height="2" fill="#0039A6" />
        <rect y="4" width="9" height="2" fill="#D52B1E" />
      </svg>
    </button>
  `,
})
export class LangToggleComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  protected readonly lang = LANG;

  constructor() {
    // A browser that never picked follows the account (set on another device or with /lang in Telegram). A browser
    // that picked tells the account, so Telegram and push use the language last chosen on the site.
    effect(() => {
      const me = this.auth.me();
      if (!me?.signedIn || !me.lang || me.lang === LANG) return;
      if (LANG_PICKED) void this.api.setLang(LANG).catch(() => undefined);
      else if (me.lang === 'en' || me.lang === 'ru') setLang(me.lang);
    });
  }

  protected async pick(l: Lang): Promise<void> {
    if (l === LANG) return;
    if (this.auth.signedIn()) await this.api.setLang(l).catch(() => undefined);
    setLang(l);
  }
}
