import { DOCUMENT, Injectable, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { ApiError, ApiService } from '../api/api.service';
import type { MeDto } from '../api/types';
import { type GisId, gisIfLoaded, loadGis } from './gis';
import { dict } from './i18n';

const T = dict({
  en: { notConfigured: 'Sign-in is not configured on this server', notConfirmed: 'Google did not confirm the sign-in. Try again.' },
  ru: { notConfigured: 'Вход не настроен на этом сервере', notConfirmed: 'Google не подтвердил вход. Попробуйте ещё раз.' },
});

const SIGNED_OUT: MeDto = { signedIn: false, name: null, authDisabled: false, lang: null, unit: null };

/**
 * Who is signed in, from /api/me and /api/auth/config, loaded once at startup. The session itself is an HttpOnly
 * cookie the server sets; this service only mirrors its state. Google sign-in (GIS) is loaded on first use.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly doc = inject(DOCUMENT);

  readonly config = resource({ loader: ({ abortSignal }) => this.api.authConfig(abortSignal) });
  private readonly meRes = resource({ loader: ({ abortSignal }) => this.api.me(abortSignal) });

  /** Current account state; null until /api/me answers. */
  readonly me = linkedSignal<MeDto | null>(() => (this.meRes.hasValue() ? this.meRes.value() : null));
  /** True once we know whether anyone is signed in (or /api/me failed, in which case nobody is). */
  readonly ready = computed(() => this.me() !== null || this.meRes.error() !== undefined);
  readonly signedIn = computed(() => this.me()?.signedIn === true);
  readonly name = computed(() => this.me()?.name ?? null);
  /** Server runs without sign-in (local dev): everything belongs to one local user. */
  readonly authDisabled = computed(() => this.me()?.authDisabled === true || (this.config.hasValue() && this.config.value().authDisabled));
  /** Google OAuth client id; null when sign-in is not configured on the server. */
  readonly clientId = computed(() => (this.config.hasValue() ? this.config.value().googleClientId : null));
  readonly configLoaded = computed(() => this.config.hasValue() || this.config.error() !== undefined);

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  private gis: Promise<GisId> | null = null;

  constructor() {
    this.api.onUnauthorized = () => this.sessionLost();
  }

  /** Loads GIS and initialises it with our client id and callback, once. */
  ensureGis(): Promise<GisId> {
    const clientId = this.clientId();
    if (!clientId) return Promise.reject(new Error(T.notConfigured));
    this.gis ??= loadGis(this.doc).then(
      (id) => {
        id.initialize({
          client_id: clientId,
          callback: (r) => void this.signInWithCredential(r.credential),
          cancel_on_tap_outside: true,
          itp_support: true,
        });
        return id;
      },
      (e: unknown) => {
        this.gis = null; // allow a retry
        throw e;
      },
    );
    return this.gis;
  }

  /** Hands a Google ID token to the server, which answers with the account and sets the session cookie. */
  async signInWithCredential(credential: string): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      this.me.set(await this.api.signInGoogle({ credential, label: deviceLabel(this.doc.defaultView?.navigator) }));
      return true;
    } catch (e) {
      this.error.set(e instanceof ApiError && e.unauthorized ? T.notConfirmed : errText(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async signOut(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.signOut();
    } catch (e) {
      if (!(e instanceof ApiError && e.unauthorized)) {
        this.error.set(errText(e));
        return;
      }
    } finally {
      this.busy.set(false);
    }
    gisIfLoaded(this.doc)?.disableAutoSelect();
    this.me.set({ ...SIGNED_OUT, authDisabled: this.authDisabled() });
  }

  /** The account was deleted, or this session revoked: drop the local state. */
  signedOutLocally(): void {
    gisIfLoaded(this.doc)?.disableAutoSelect();
    this.me.set({ ...SIGNED_OUT, authDisabled: this.authDisabled() });
  }

  /** Re-reads /api/me. */
  refresh(): void {
    this.meRes.reload();
  }

  /** A request got 401: the server no longer knows our session. */
  private sessionLost(): void {
    const m = this.me();
    if (m?.signedIn && !m.authDisabled) this.me.set({ ...m, signedIn: false, name: null });
  }
}

interface UaData {
  brands?: readonly { brand: string; version: string }[];
  platform?: string;
  mobile?: boolean;
}

/** A short "Browser on OS" label for the sessions list, from userAgentData when the browser has it, else the UA string. */
export function deviceLabel(nav?: Pick<Navigator, 'userAgent'> & { userAgentData?: UaData }): string {
  if (!nav) return 'unknown browser';
  const data = nav.userAgentData;
  const ua = nav.userAgent ?? '';
  const brand = data?.brands?.map((b) => b.brand).find((b) => !/not.?a.?brand|chromium/i.test(b))
    ?? (data?.brands?.some((b) => /chromium/i.test(b.brand)) ? 'Chromium' : null);
  const browser = brand ? brand.replace(/^Google /, '') : browserFromUa(ua);
  const os = data?.platform || osFromUa(ua);
  return os ? `${browser} on ${os}` : browser;
}

function browserFromUa(ua: string): string {
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Browser';
}

function osFromUa(ua: string): string {
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.detail || e.message;
  return e instanceof Error ? e.message : String(e);
}
