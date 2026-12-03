import { fmtAgree, fmtAsOf, fmtCompact, fmtDuration, fmtPct, fmtPrice, fmtShare, fmtTime, signClass } from './format';

describe('format', () => {
  it('formats prices with adaptive precision', () => {
    expect(fmtPrice(118.47529)).toBe('118.5');
    expect(fmtPrice(2.3078)).toBe('2.31');
    expect(fmtPrice(387545.06)).toBe('387,545');
    expect(fmtPrice(0.000346899)).toBe('0.000347');
    expect(fmtPrice(0.0488)).toBe('0.0488');
    expect(fmtPrice(1e-13)).toBe('0');
    expect(fmtPrice(null)).toBe('—');
    expect(fmtPrice(Number.NaN)).toBe('—');
  });

  it('always signs percentages', () => {
    expect(fmtPct(0.12)).toBe('+12.0%');
    expect(fmtPct(-0.0812)).toBe('-8.1%');
    expect(fmtPct(4.1642)).toBe('+416.4%');
    expect(fmtPct(12.5)).toBe('+1,250%');
    expect(fmtPct(0)).toBe('0.0%');
    expect(fmtPct(0.00001)).toBe('0.0%');
    expect(fmtPct(undefined)).toBe('—');
    expect(fmtPct(0.5, 0)).toBe('+50%');
  });

  it('formats shares, compact amounts and agreement', () => {
    expect(fmtShare(0.8)).toBe('80%');
    expect(fmtCompact(56338.99)).toBe('56.3k');
    expect(fmtCompact(2_500_000)).toBe('2.50M');
    expect(fmtCompact(764)).toBe('764');
    expect(fmtCompact(1.125)).toBe('1.13');
    expect(fmtAgree(0.8, 5)).toBe('4/5');
    expect(fmtAgree(2 / 3, 3)).toBe('2/3');
    expect(fmtAgree(1, 0)).toBe('—');
  });

  it('gives a sign class, not colour alone', () => {
    expect(signClass(0.1)).toBe('up');
    expect(signClass(-0.1)).toBe('down');
    expect(signClass(0)).toBe('flat');
    expect(signClass(null)).toBe('flat');
  });

  it('shows times in Asia/Tbilisi (UTC+4)', () => {
    const t = Date.UTC(2024, 11, 30, 10, 0) / 1000; // 10:00 UTC = 14:00 Tbilisi
    expect(fmtTime(t)).toBe('2024-12-30 14:00');
    expect(fmtTime(t, t + 3600)).toBe('14:00');
    // 21:00 UTC is already the next day in Tbilisi
    expect(fmtTime(Date.UTC(2024, 11, 30, 21, 0) / 1000)).toBe('2024-12-31 01:00');
  });

  it('formats durations and data age', () => {
    expect(fmtDuration(80 * 60)).toBe('1 h 20 min');
    expect(fmtDuration(45 * 60)).toBe('45 min');
    expect(fmtDuration(3 * 86400 + 4 * 3600 + 59)).toBe('3 d 4 h');
    const t = Date.UTC(2024, 11, 30, 10, 0) / 1000;
    expect(fmtAsOf(t, t + 80 * 60)).toBe('as of 14:00, 1 h 20 min ago');
    expect(fmtAsOf(t, t + 10)).toBe('as of 14:00, just now');
    expect(fmtAsOf(null, t)).toBe('no data yet');
  });
});
