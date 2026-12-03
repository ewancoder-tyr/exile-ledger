import { poe2dbUrl } from './poedb';

describe('poe2dbUrl', () => {
  it('builds the poe2db page from the English name', () => {
    expect(poe2dbUrl('Divine Orb')).toBe('https://poe2db.tw/us/Divine_Orb');
    expect(poe2dbUrl('Mageblood')).toBe('https://poe2db.tw/us/Mageblood');
  });

  it('removes apostrophes, including typographic ones', () => {
    expect(poe2dbUrl("Hinekora's Lock")).toBe('https://poe2db.tw/us/Hinekoras_Lock');
    expect(poe2dbUrl('Atziri’s Disdain')).toBe('https://poe2db.tw/us/Atziris_Disdain');
  });

  it('drops a trailing parenthetical such as a gem level or a corrupted marker', () => {
    expect(poe2dbUrl('Uncut Spirit Gem (Level 20)')).toBe('https://poe2db.tw/us/Uncut_Spirit_Gem');
    expect(poe2dbUrl('Headhunter (corrupted)')).toBe('https://poe2db.tw/us/Headhunter');
    expect(poe2dbUrl('Uncut Skill Gem (Level 19) (corrupted)')).toBe('https://poe2db.tw/us/Uncut_Skill_Gem');
  });

  it('collapses whitespace and URL-encodes what is left', () => {
    expect(poe2dbUrl('  Orb of  Alchemy ')).toBe('https://poe2db.tw/us/Orb_of_Alchemy');
    expect(poe2dbUrl('Rune & Stone')).toBe('https://poe2db.tw/us/Rune_%26_Stone');
    expect(poe2dbUrl('Lösung')).toBe('https://poe2db.tw/us/L%C3%B6sung');
  });

  it('returns null for blank names', () => {
    expect(poe2dbUrl('')).toBeNull();
    expect(poe2dbUrl(null)).toBeNull();
    expect(poe2dbUrl('(Level 3)')).toBeNull();
  });
});
