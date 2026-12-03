/** The three anchor currencies: the only item names the dashboard may know, in display order. */
export const ANCHOR_NAMES: readonly string[] = ['Divine Orb', 'Exalted Orb', 'Chaos Orb'];

/** Display order for anchor rows: Divine, Exalted, Chaos, then anything else in its original order. */
export function byAnchorOrder<T extends { name: string }>(rows: readonly T[]): T[] {
  const rank = (r: T) => { const i = ANCHOR_NAMES.indexOf(r.name); return i < 0 ? ANCHOR_NAMES.length : i; };
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}
