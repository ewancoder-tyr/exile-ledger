/** Lower-cased search words; empty when the query is blank. */
export function searchTerms(q: string): string[] {
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** True when every word of the query appears in one of the fields (any order, case-insensitive). */
export function matchesAll(terms: readonly string[], ...fields: (string | null | undefined)[]): boolean {
  if (terms.length === 0) return true;
  const hay = fields.filter(Boolean).join(' ').toLowerCase();
  return terms.every((t) => hay.includes(t));
}
