import { describe, expect, it } from 'vitest';
import { ratioText } from './exchange.page';
import { allUnitsText } from '../shared/price-tip.directive';

describe('exchange page helpers', () => {
  it('says how many per Exalted below one, and Exalted each above', () => {
    expect(ratioText(0.25)).toBe('4.00 per Ex');
    expect(ratioText(1.66)).toBe('1.66 Ex each');
    expect(ratioText(0)).toBe('—');
  });
  it('writes a price in all three currencies, the site unit first', () => {
    expect(allUnitsText(1, 'ex', { exPerDiv: 250, chaosPerDiv: 20 })).toBe('The same in all three: 0.00400 Div · 250 Ex · 20.0 Chaos'.replace('250 Ex', '1.00 Ex').replace('20.0 Chaos', '0.0800 Chaos'));
    expect(allUnitsText(null, 'ex', { exPerDiv: 250, chaosPerDiv: 20 })).toBeNull();
  });
});
