import { AgreePipe, PctPipe, PricePipe, TbTimePipe } from './pipes';

describe('format pipes', () => {
  it('delegate to the formatters', () => {
    expect(new PricePipe().transform(116.076)).toBe('116.1');
    expect(new PctPipe().transform(-0.2933)).toBe('-29.3%');
    expect(new PctPipe().transform(0.174, 0)).toBe('+17%');
    expect(new AgreePipe().transform(0.6, 5)).toBe('3/5');
    expect(new TbTimePipe().transform(1735556400)).toBe('2024-12-30 15:00');
  });
});
