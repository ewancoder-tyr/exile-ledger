// The currency the whole site counts and judges in: Divine Orbs (default), Exalted Orbs for a player who does not own
// a Divine yet, or Chaos Orbs. Read once per page load like the language: switching stores the pick and reloads, so labels
// and API numbers always change together. The API does the work (Unit.cs): each unit gives the three anchors a role
// (yardstick, other, third): Div (Div, Ex, Chaos), Ex (Ex, Div, Chaos), Chaos (Chaos, Ex, Div). "…Div" fields are in the
// yardstick, their "…Ex" partners in the other one, "…Chaos" ones in the third; exPerDiv and chaosPerDiv are always the real rates.

export type UnitCode = 'div' | 'ex' | 'chaos';
export const UNITS: readonly UnitCode[] = ['div', 'ex', 'chaos'];
export const UNIT_KEY = 'exile-ledger.unit';
/** Request header that tells the API which unit to answer in. */
export const UNIT_HEADER = 'X-Unit';

export function parseUnit(v: string | null | undefined): UnitCode | null {
  return v === 'div' || v === 'ex' || v === 'chaos' ? v : null;
}

function readKey(k: string): string | null { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } }

/** What the account was last told, so a later /unit in Telegram is not overwritten by this browser on every visit. */
export const UNIT_SENT_KEY = 'exile-ledger.unit.sent';
/** True when this browser ever picked a unit; otherwise it follows the account. */
export const UNIT_PICKED = readKey(UNIT_KEY) !== null;
export const unitSent = (): string | null => readKey(UNIT_SENT_KEY);
export function markUnitSent(u: UnitCode): void { try { globalThis.localStorage?.setItem(UNIT_SENT_KEY, u); } catch { /* storage blocked */ } }

export const UNIT: UnitCode = parseUnit(readKey(UNIT_KEY)) ?? 'div';
export const IN_DIV = UNIT === 'div';
export const IN_EX = UNIT === 'ex';
export const IN_CHAOS = UNIT === 'chaos';

/** The three anchors in a unit's roles: (yardstick, other, third). */
export function roles(u: UnitCode = UNIT): readonly [UnitCode, UnitCode, UnitCode] {
  return u === 'ex' ? ['ex', 'div', 'chaos'] : u === 'chaos' ? ['chaos', 'ex', 'div'] : ['div', 'ex', 'chaos'];
}
export const OTHER: UnitCode = roles()[1];
export const THIRD: UnitCode = roles()[2];

const SHORT: Record<UnitCode, string> = { div: 'Div', ex: 'Ex', chaos: 'Chaos' };
const PLURAL: Record<UnitCode, string> = { div: 'Divines', ex: 'Exalts', chaos: 'Chaos Orbs' };
const ONE: Record<UnitCode, string> = { div: 'Divine', ex: 'Exalted', chaos: 'Chaos' };
export const shortOf = (u: UnitCode): string => SHORT[u];

/** Short name of the unit, of the other of the pair, and of the third anchor. */
export const U = SHORT[UNIT];
export const O = SHORT[OTHER];
export const T = SHORT[THIRD];
/** The item everything is measured against. */
export const YARDSTICK = `${ONE[UNIT]} Orb`;

export function setUnit(u: UnitCode): void {
  if (u === UNIT) return;
  try { globalThis.localStorage?.setItem(UNIT_KEY, u); } catch { return; /* storage blocked: a reload would change nothing */ }
  globalThis.location?.reload();
}

/** Fills the unit placeholders of a text: {U} Div/Ex/Chaos, {O} the other one, {T} the third, {Us} Divines/Exalts/Chaos Orbs,
 *  {U1} Divine/Exalted/Chaos, {O1} and {T1} the other and the third that way. */
export function withUnit(s: string, u: UnitCode = UNIT): string {
  const [y, o, t] = roles(u);
  return s.replace(/\{(Us|U1|O1|T1|U|O|T)\}/g, (_, k: string) =>
    k === 'U' ? SHORT[y] : k === 'O' ? SHORT[o] : k === 'T' ? SHORT[t] : k === 'Us' ? PLURAL[y] : k === 'U1' ? ONE[y] : k === 'O1' ? ONE[o] : ONE[t]);
}

/** `withUnit` over every text of a dictionary: strings, arrays, nested objects and functions that return text. */
export function fillUnits<T>(v: T): T {
  if (typeof v === 'string') return withUnit(v) as T;
  if (typeof v === 'function') return ((...a: unknown[]) => fillUnits((v as (...x: unknown[]) => unknown)(...a))) as T;
  if (Array.isArray(v)) return v.map((x: unknown) => fillUnits(x)) as T;
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillUnits(x as unknown)])) as T;
  return v;
}

/** Units per Divine of each anchor, from the context's rates (null when unknown). */
export interface AnchorRates { exPerDiv: number | null | undefined; chaosPerDiv: number | null | undefined }

/** A value in `from` expressed in every anchor: [Div, Ex, Chaos]; null where a rate is missing. */
export function inAllUnits(v: number, from: UnitCode, r: AnchorRates): Record<UnitCode, number | null> {
  const per: Record<UnitCode, number | null> = {
    div: 1,
    ex: r.exPerDiv && r.exPerDiv > 0 ? r.exPerDiv : null,
    chaos: r.chaosPerDiv && r.chaosPerDiv > 0 ? r.chaosPerDiv : null,
  };
  const src = per[from];
  const div = src ? v / src : null;
  return {
    div: div,
    ex: div !== null && per.ex ? div * per.ex : null,
    chaos: div !== null && per.chaos ? div * per.chaos : null,
  };
}
