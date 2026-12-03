import { COLORS, cssVar, pastColor, readChartTheme, resolveColor, themeOptions, tint, withAlpha } from './chart-theme';

describe('chart theme', () => {
  afterEach(() => document.documentElement.removeAttribute('style'));

  it('reads CSS variables from the root, with dark fallbacks when missing', () => {
    document.documentElement.style.setProperty('--c-div', '#123456');
    expect(cssVar('--c-div')).toBe('#123456');
    expect(cssVar('--c-ex')).toBe('#86aee6'); // fallback
  });

  it('resolves tokens, tints and literals', () => {
    document.documentElement.style.setProperty('--c-ex', '#102030');
    expect(resolveColor(COLORS.ex)).toBe('#102030');
    expect(resolveColor(tint(COLORS.ex, 0.5))).toBe('rgba(16,32,48,0.5)');
    expect(resolveColor('#abcdef')).toBe('#abcdef');
    expect(resolveColor(pastColor(9))).toBe(cssVar('--c-past-1'));
  });

  it('applies alpha to hex and rgba colours', () => {
    expect(withAlpha('#fff', 0.2)).toBe('rgba(255,255,255,0.2)');
    expect(withAlpha('rgba(10, 20, 30, 0.5)', 0.5)).toBe('rgba(10,20,30,0.25)');
    expect(withAlpha('red', 0.5)).toBe('red');
  });

  it('builds chart options from the current variables', () => {
    document.documentElement.style.setProperty('--chart-bg', '#faf5ea');
    document.documentElement.style.setProperty('--chart-grid', '#ece3d0');
    const t = readChartTheme();
    const o = themeOptions(t);
    expect(o.layout?.background).toEqual({ type: 'solid', color: '#faf5ea' });
    expect(o.grid?.vertLines?.color).toBe('#ece3d0');
    expect(o.rightPriceScale?.borderColor).toBe(t.border);
  });
});
