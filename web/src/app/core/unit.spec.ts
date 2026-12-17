import { describe, expect, it } from 'vitest';
import { fillUnits, inAllUnits, roles, withUnit } from './unit';

describe('unit placeholders', () => {
  it('names the unit, the other one and the third in every mode', () => {
    const s = '{U}/{O}/{T}: holding {Us}, the {U1}, not the {O1} or {T1}';
    expect(withUnit(s, 'div')).toBe('Div/Ex/Chaos: holding Divines, the Divine, not the Exalted or Chaos');
    expect(withUnit(s, 'ex')).toBe('Ex/Div/Chaos: holding Exalts, the Exalted, not the Divine or Chaos');
    expect(withUnit(s, 'chaos')).toBe('Chaos/Ex/Div: holding Chaos Orbs, the Chaos, not the Exalted or Divine');
  });
  it('fills strings, functions, arrays and nested objects', () => {
    const t = fillUnits({ a: 'in {U}', f: (n: number) => `${n} {U}`, list: [{ tip: '{Us}' }], n: 3 });
    expect([t.a, t.f(2), t.list[0].tip, t.n]).toEqual(['in Div', '2 Div', 'Divines', 3]);
  });
  it('rotates the anchors into the roles the API uses', () => {
    expect(roles('chaos')).toEqual(['chaos', 'ex', 'div']);
    expect(roles('ex')).toEqual(['ex', 'div', 'chaos']);
  });
  it('converts a value into all three anchors', () => {
    expect(inAllUnits(10, 'chaos', { exPerDiv: 250, chaosPerDiv: 20 })).toEqual({ div: 0.5, ex: 125, chaos: 10 });
    expect(inAllUnits(1, 'ex', { exPerDiv: 250, chaosPerDiv: null })).toEqual({ div: 0.004, ex: 1, chaos: null });
  });
});
