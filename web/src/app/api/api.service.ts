import { Injectable } from '@angular/core';
import type { paths } from './schema';
import { LANG, LANG_HEADER, type Lang } from '../core/i18n';
import type { UnitCode } from '../core/unit';
import { UNIT, UNIT_HEADER } from '../core/unit';
import type {
  AdviceMode, GoogleSignInDto, HoldingsDto, Interval, MeDto, MoverWindow, Numeraire, ParseResultDto, PriceCheckDto, ProfileDto,
  PushSubscriptionDto, PushTestDto, SaveHoldingsDto, Segment, TelegramLinkDto,
} from './types';

type GetPath = { [P in keyof paths]: paths[P] extends { get: unknown } ? P : never }[keyof paths];
type Op<P extends GetPath> = paths[P] extends { get: infer G } ? G : never;
/** JSON body of the 200 response of GET `P`, straight from the generated schema. */
export type Json<P extends GetPath> =
  Op<P> extends { responses: { 200: { content: { 'application/json': infer T } } } } ? T : never;
type PathParams<P extends GetPath> = Op<P> extends { parameters: { path: infer X } } ? X : never;
type QueryParams<P extends GetPath> = Op<P> extends { parameters: { query?: infer X } } ? X : never;

/** Hand-set lower bounds (in the site's unit) for the filter's T1, T2 and T3; null keeps the character level's default. */
export type FilterTiers = { t1: number | null; t2: number | null; t3: number | null } | undefined;
const tierQuery = (t: FilterTiers) => ({ t1: t?.t1 ?? undefined, t2: t?.t2 ?? undefined, t3: t?.t3 ?? undefined });

export class ApiError extends Error {
  constructor(readonly status: number, readonly url: string, readonly detail = '') {
    super(detail || (status === 401 ? 'Sign in required' : `HTTP ${status} for ${url}`));
  }
  /** The server answered 401: no session, or the session ended. */
  get unauthorized(): boolean {
    return this.status === 401;
  }
}

/**
 * Thin typed client over fetch. Every method takes an optional AbortSignal (Angular resource() passes one).
 * The session is an HttpOnly cookie: same-origin requests carry it, the client never sees a token.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  /** Called on every 401 answer, so the auth state can drop a session the server no longer knows. Set by AuthService. */
  onUnauthorized: (() => void) | null = null;
  /** The context bar's league, span and rules, added to every GET (set by ViewService; the API reads them in ViewQuery). */
  extraQuery: (() => Record<string, unknown>) | null = null;

  status(signal?: AbortSignal) {
    return this.get('/api/status', {}, signal);
  }
  leagues(signal?: AbortSignal) {
    return this.get('/api/leagues', {}, signal);
  }
  overview(leagueId: number, window: MoverWindow, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/overview', { path: { leagueId }, query: { window } }, signal);
  }
  advice(leagueId: number, mode: AdviceMode, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/advice', { path: { leagueId }, query: { mode } }, signal);
  }
  exchange(leagueId: number, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/exchange', { path: { leagueId } }, signal);
  }
  items(leagueId: number, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/items', { path: { leagueId } }, signal);
  }
  index(leagueId: number, name: string, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/index/{name}', { path: { leagueId, name } }, signal);
  }
  curve(leagueId: number, series: string, signal?: AbortSignal) {
    return this.getOrNull('/api/leagues/{leagueId}/curve/{series}', { path: { leagueId, series } }, signal);
  }
  item(leagueId: number, itemId: number, signal?: AbortSignal) {
    return this.getOrNull('/api/leagues/{leagueId}/items/{itemId}', { path: { leagueId, itemId } }, signal);
  }
  candles(leagueId: number, itemId: number, interval: Interval, numeraire: Numeraire, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/items/{itemId}/candles',
      { path: { leagueId, itemId }, query: { interval, numeraire } }, signal);
  }
  stats(leagueId: number, itemId: number, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/items/{itemId}/stats', { path: { leagueId, itemId } }, signal);
  }
  lifecycle(hardcore: boolean, signal?: AbortSignal) {
    return this.get('/api/lifecycle', { query: { hardcore } }, signal);
  }
  /** null when the item has no past-league history (the API answers 200 with row = null). */
  async lifecycleItem(itemId: number, hardcore: boolean, signal?: AbortSignal) {
    const dto = await this.get('/api/lifecycle/{itemId}', { path: { itemId }, query: { hardcore } }, signal);
    const row = dto.row;
    return row ? { ...dto, row } : null;
  }
  /** Every league's path of one item by league day, plus the past-league band; null when the item is unknown. */
  lifecycleCurves(itemId: number, hardcore: boolean, signal?: AbortSignal) {
    return this.getOrNull('/api/lifecycle/{itemId}/curves', { path: { itemId }, query: { hardcore } }, signal);
  }
  /** Patch-note caveats in force (public). */
  caveats(signal?: AbortSignal) {
    return this.get('/api/caveats', {}, signal);
  }
  longTerm(hardcore: boolean, segment: Segment, signal?: AbortSignal) {
    return this.get('/api/longterm', { query: { hardcore, segment } }, signal);
  }

  // ---- Player ----
  context(signal?: AbortSignal) {
    return this.get('/api/context', {}, signal);
  }
  profile(signal?: AbortSignal) {
    return this.get('/api/profile', {}, signal);
  }
  saveProfile(body: ProfileDto) {
    return this.send<ProfileDto>('PUT', '/api/profile', body);
  }
  itemNames(signal?: AbortSignal) {
    return this.get('/api/item-names', {}, signal);
  }
  holdings(signal?: AbortSignal) {
    return this.get('/api/holdings', {}, signal);
  }
  saveHoldings(body: SaveHoldingsDto) {
    return this.send<HoldingsDto>('PUT', '/api/holdings', body);
  }
  parseHoldings(text: string) {
    return this.send<ParseResultDto>('POST', '/api/holdings/parse', { text });
  }
  today(signal?: AbortSignal) {
    return this.get('/api/today', {}, signal);
  }
  loot(level: number | null, signal?: AbortSignal) {
    return this.get('/api/loot', { query: { level: level ?? undefined } }, signal);
  }
  priceCheck(text: string) {
    return this.send<PriceCheckDto>('POST', '/api/pricecheck', { text });
  }
  /** URL of the generated loot filter (a file download). `tiers`: hand-set lower bounds (in the site's unit) for T1, T2, T3 (null = level default). */
  lootFilterUrl(minEx?: number | null, strictness?: number | null, tiers?: FilterTiers): string {
    return buildUrl('/api/lootfilter', undefined, { minEx: minEx ?? undefined, strictness: strictness ?? undefined, ...tierQuery(tiers) });
  }
  installLootFilter(minEx?: number | null, strictness?: number | null, tiers?: FilterTiers) {
    return this.send<string>('POST', buildUrl('/api/lootfilter/install', undefined, { minEx: minEx ?? undefined, strictness: strictness ?? undefined, ...tierQuery(tiers) }), undefined);
  }
  /** What each highlight tier would hold with these bounds (before writing the filter). */
  lootFilterPreview(minEx: number | null, tiers: FilterTiers, signal?: AbortSignal) {
    return this.get('/api/lootfilter/preview', { query: { minEx: minEx ?? undefined, ...tierQuery(tiers) } }, signal);
  }
  /** Stash-search text for the items one Decide verdict names (null = all), optionally only what you hold. */
  stashSearch(verdict: string | null, held: boolean, kind: string | null, signal?: AbortSignal) {
    return this.get('/api/stashsearch', { query: { verdict: verdict ?? undefined, held: held || undefined, kind: kind || undefined } }, signal);
  }
  lootFilterInfo(signal?: AbortSignal) {
    return this.get('/api/lootfilter/info', {}, signal);
  }
  uniques(signal?: AbortSignal) {
    return this.get('/api/uniques', {}, signal);
  }
  uniqueHistory(key: string, signal?: AbortSignal) {
    return this.getOrNull('/api/uniques/history', { query: { key } }, signal);
  }
  /** Where to keep wealth: Divine, Exalted, Chaos and every other item measured four ways over the profile's span. */
  store(signal?: AbortSignal) {
    return this.get('/api/store', {}, signal);
  }
  /** Every background data source: newest data, last runs, holes. */
  dataHealth(signal?: AbortSignal) {
    return this.get('/api/health/data', {}, signal);
  }
  /** Every asset (currency, uniques, non-unique bases) with one verdict against the same yardstick; thresholds default server-side. */
  /** Verdicts over the context bar's span and rules (sent with every call). */
  decide(signal?: AbortSignal) {
    return this.get('/api/decide', {}, signal);
  }
  /** Find: one dossier for a Decide key, or for a name / an item pasted from the game (q). */
  lookup(by: { key?: string; q?: string }, signal?: AbortSignal) {
    return this.get('/api/lookup', { query: by.key ? { key: by.key } : { q: by.q ?? '' } }, signal);
  }
  /** Everything Find can open, for its suggestions. */
  lookupIndex(signal?: AbortSignal) {
    return this.get('/api/lookup/index', {}, signal);
  }
  /** Purchasing power by league age for up to eight assets (keys from decide()). */
  compare(keys: readonly string[], signal?: AbortSignal) {
    return this.get('/api/compare', { query: { keys: keys.join(',') } }, signal);
  }
  /** Cross-league backtest: accuracy of every kind × mode × span. */
  backtest(signal?: AbortSignal) {
    return this.get('/api/backtest', {}, signal);
  }
  /** Past-league checks for one exchange item; null when it has none (404). */
  backtestItem(itemId: number, signal?: AbortSignal) {
    return this.getOrNull('/api/backtest/item/{itemId}', { path: { itemId } }, signal);
  }
  /** Past-league checks for one unique (asking prices); null when it has none (404). */
  backtestUnique(name: string, baseType: string | null | undefined, signal?: AbortSignal) {
    return this.getOrNull('/api/backtest/unique', { query: { name, baseType: baseType ?? undefined } }, signal);
  }
  screener(leagueId: number, signal?: AbortSignal) {
    return this.get('/api/leagues/{leagueId}/screener', { path: { leagueId } }, signal);
  }

  // ---- Account (Google sign-in; the server sets an HttpOnly session cookie) ----
  authConfig(signal?: AbortSignal) {
    return this.get('/api/auth/config', {}, signal);
  }
  me(signal?: AbortSignal) {
    return this.get('/api/me', {}, signal);
  }
  signInGoogle(body: GoogleSignInDto) {
    return this.send<MeDto>('POST', '/api/auth/google', body);
  }
  signOut() {
    return this.send<void>('POST', '/api/auth/signout', undefined);
  }
  /** Deletes the account and everything stored for it. */
  deleteAccount() {
    return this.send<void>('DELETE', '/api/me', undefined);
  }
  sessions(signal?: AbortSignal) {
    return this.get('/api/me/sessions', {}, signal);
  }
  revokeSession(id: number) {
    return this.send<void>('DELETE', buildUrl('/api/me/sessions/{id}', { id }), undefined);
  }
  telegram(signal?: AbortSignal) {
    return this.get('/api/me/telegram', {}, signal);
  }
  telegramLink() {
    return this.send<TelegramLinkDto>('POST', '/api/me/telegram/link', undefined);
  }
  /** Stores the account's language, so Telegram and push messages use it too. */
  setLang(lang: Lang) {
    return this.send<void>('PUT', '/api/me/lang', { lang });
  }
  /** Stores the account's unit, so Telegram and push messages count in it too. */
  setUnit(unit: UnitCode) {
    return this.send<void>('PUT', '/api/me/unit', { unit });
  }
  telegramUnlink() {
    return this.send<void>('DELETE', '/api/me/telegram', undefined);
  }
  pushKey(signal?: AbortSignal) {
    return this.get('/api/push/key', {}, signal);
  }
  pushSubscribe(body: PushSubscriptionDto) {
    return this.send<void>('POST', '/api/push/subscribe', body);
  }
  pushUnsubscribe(body: PushSubscriptionDto) {
    return this.send<void>('POST', '/api/push/unsubscribe', body);
  }
  pushTest() {
    return this.send<PushTestDto>('POST', '/api/push/test', undefined);
  }

  /**
   * PUT/POST/DELETE with an optional JSON body. An error answer's text (a plain string, or ProblemDetails' detail/title)
   * is thrown as ApiError. 204 resolves to undefined.
   */
  private async send<T>(method: 'PUT' | 'POST' | 'DELETE', url: string, body: unknown): Promise<T> {
    const res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', [LANG_HEADER]: LANG, [UNIT_HEADER]: UNIT, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw await this.fail(res, url);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  private async get<P extends GetPath>(
    path: P,
    params: { path?: PathParams<P>; query?: QueryParams<P> },
    signal?: AbortSignal,
  ): Promise<Json<P>> {
    const query = { ...(this.extraQuery?.() ?? {}), ...((params.query ?? {}) as Record<string, unknown>) };
    const url = buildUrl(path, params.path as Record<string, unknown> | undefined, query);
    const res = await fetch(url, { signal, credentials: 'same-origin', headers: { Accept: 'application/json', [LANG_HEADER]: LANG, [UNIT_HEADER]: UNIT } });
    if (!res.ok) throw await this.fail(res, url);
    return (await res.json()) as Json<P>;
  }

  private async fail(res: Response, url: string): Promise<ApiError> {
    if (res.status === 401) this.onUnauthorized?.();
    let detail = '';
    try { detail = errorText(await res.text()); } catch { /* ignore */ }
    return new ApiError(res.status, url, detail);
  }

  private async getOrNull<P extends GetPath>(
    path: P,
    params: { path?: PathParams<P>; query?: QueryParams<P> },
    signal?: AbortSignal,
  ): Promise<Json<P> | null> {
    try {
      return await this.get(path, params, signal);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }
}

export function buildUrl(path: string, pathParams?: Record<string, unknown>, query?: Record<string, unknown>): string {
  let url = path.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = pathParams?.[k];
    if (v === undefined || v === null) throw new Error(`missing path parameter ${k} for ${path}`);
    return encodeURIComponent(String(v));
  });
  const qs = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  if (qs) url += `?${qs}`;
  return url;
}

/** Message from an error body: a JSON string, ProblemDetails (detail, else title), or plain text. */
export function errorText(body: string): string {
  const t = body.trim();
  if (!t) return '';
  try {
    const j: unknown = JSON.parse(t);
    if (typeof j === 'string') return j;
    if (j && typeof j === 'object') {
      const o = j as { detail?: unknown; title?: unknown };
      if (typeof o.detail === 'string' && o.detail) return o.detail;
      if (typeof o.title === 'string') return o.title;
    }
    return '';
  } catch {
    return t.replace(/^"|"$/g, '');
  }
}
