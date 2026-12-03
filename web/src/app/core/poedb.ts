// Links to poe2db.tw, the PoE2 item database, for reading an item's details. Display only.

export const POE2DB_BASE = 'https://poe2db.tw/us/';

/**
 * poe2db page for an English item name: apostrophes removed, a trailing parenthetical such as
 * " (Level 20)" or " (corrupted)" dropped, spaces as underscores, URL-encoded.
 * "Hinekora's Lock" -> .../Hinekoras_Lock, "Uncut Spirit Gem (Level 20)" -> .../Uncut_Spirit_Gem.
 * Null for a blank name.
 */
export function poe2dbUrl(name: string | null | undefined): string | null {
  if (!name) return null;
  let n = name.trim();
  // Drop trailing parentheticals (possibly several: "X (Level 20) (corrupted)").
  for (let prev = ''; prev !== n;) { prev = n; n = n.replace(/\s*\([^()]*\)\s*$/, '').trim(); }
  n = n.replace(/['’‘`]/g, '').replace(/\s+/g, '_');
  return n ? POE2DB_BASE + encodeURIComponent(n) : null;
}
