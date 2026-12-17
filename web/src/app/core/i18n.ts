// UI language. English is the default, Russian the option. Item, currency, base and unique names stay in English in
// both languages: players search the trade site and the exchange by their English names.
//
// The language is read once when the page loads and stays fixed for the page's lifetime: switching stores the pick
// and reloads, so every API answer (which carries server-written sentences) is fetched again in the new language.

import { fillUnits } from './unit';

export type Lang = 'en' | 'ru';
export const LANGS: readonly Lang[] = ['en', 'ru'];
export const LANG_KEY = 'exile-ledger.lang';
/** Request header that tells the API which language to write its sentences in. */
export const LANG_HEADER = 'X-Lang';

function readStored(): Lang | null {
  try {
    const v = globalThis.localStorage?.getItem(LANG_KEY);
    return v === 'ru' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

/** True when this browser has a stored pick (otherwise it shows the default, English). */
export const LANG_PICKED = readStored() !== null;
/** The language of this page load. */
export const LANG: Lang = readStored() ?? 'en';
export const RU = LANG === 'ru';

/** Stores the pick and reloads, so static text and server text switch together. */
export function setLang(lang: Lang): void {
  if (lang === LANG) return;
  try { globalThis.localStorage?.setItem(LANG_KEY, lang); } catch { /* storage blocked: nothing to remember */ }
  globalThis.location?.reload();
}

/**
 * A component's or module's texts in both languages: returns the current language's object. TypeScript checks that
 * the Russian object has exactly the English one's keys and value types (strings, or functions with the same
 * parameters), so a missing translation is a build error.
 *
 * Unit placeholders ({U}, {O}, {Us}, {U1}, {O1}; see unit.ts) are filled in, so one text serves both units.
 *
 *   const T = dict({ en: { title: 'Today', startsIn: (t: string) => `starts in ${t}` },
 *                    ru: { title: 'Сегодня', startsIn: (t) => `начнётся через ${t}` } });
 */
export function dict<T extends object>(d: { en: T; ru: NoInfer<T> }): T {
  return fillUnits(RU ? d.ru : d.en);
}

/** One-off text without a dictionary. Prefer `dict` when a file has more than a few strings. */
export function tr(en: string, ru: string): string {
  return RU ? ru : en;
}

/**
 * Russian plural form: plural(n, 'предмет', 'предмета', 'предметов') -> 1 предмет, 3 предмета, 5 предметов.
 * English callers pass the same three slots as (one, other, other).
 */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(Math.trunc(n));
  if (!RU) return a === 1 ? one : many;
  const m10 = a % 10, m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
