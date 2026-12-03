// Pure display formatting. No market maths here: values arrive display-ready from the API.
import { dict, plural } from './i18n';

/** Words in formatted values; numbers and dates keep one format in both languages. */
const T = dict({
  en: {
    d: 'd', h: 'h', min: 'min',
    noData: 'no data yet',
    asOf: (time: string, ago: string) => `as of ${time}, ${ago}`,
    justNow: 'just now',
    ago: (dur: string) => `${dur} ago`,
    day: (d: string) => `day ${d}`,
    noPrior: 'no past-league data',
    priorHead: (median: string, from: string, to: string) => `Past leagues, poe2scout asking prices (supplementary): median ${median} from ${from} to ${to}`,
    priorRange: (lo: string, hi: string, n: number, k: number) => `range ${lo} .. ${hi} · ${n} league(s), ${k}/${n} agree`,
    priorExcluded: (x: number) => ` · ${x} left out for suspect data`,
  },
  ru: {
    d: 'д', h: 'ч', min: 'мин',
    noData: 'данных пока нет',
    asOf: (time, ago) => `на ${time}, ${ago}`,
    justNow: 'только что',
    ago: (dur) => `${dur} назад`,
    day: (d) => `день ${d}`,
    noPrior: 'нет данных по прошлым лигам',
    priorHead: (median, from, to) => `Прошлые лиги, запрашиваемые цены poe2scout (дополнительно): медиана ${median}, ${from} → ${to}`,
    priorRange: (lo, hi, n, k) => `диапазон ${lo} .. ${hi} · ${n} ${plural(n, 'лига', 'лиги', 'лиг')}, согласны ${k}/${n}`,
    priorExcluded: (x) => ` · ${x} ${plural(x, 'не учтена', 'не учтены', 'не учтено')} из-за подозрительных данных`,
  },
});

export const TZ = 'Asia/Tbilisi';
export const DASH = '—';

type Num = number | null | undefined;

export const isNum = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

/** Adaptive precision for prices that span 1e-5 .. 1e6. */
export function fmtPrice(v: Num): string {
  if (!isNum(v)) return DASH;
  const a = Math.abs(v);
  if (a < 1e-9) return '0';
  if (a >= 10000) return group(v, 0);
  if (a >= 100) return group(v, 1);
  if (a >= 1) return group(v, 2);
  // below 1: three significant digits, no exponent
  const decimals = Math.min(10, 2 - Math.floor(Math.log10(a)));
  return v.toFixed(decimals);
}

/** Compact amounts: 1234 -> "1.23k", 2.5e6 -> "2.50M". */
export function fmtCompact(v: Num): string {
  if (!isNum(v)) return DASH;
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1) + 'k';
  if (a >= 1e3) return (v / 1e3).toFixed(2) + 'k';
  return Number.isInteger(v) ? String(v) : fmtPrice(v);
}

export function fmtInt(v: Num): string {
  return isNum(v) ? group(Math.round(v), 0) : DASH;
}

/** Fraction to signed percent: 0.123 -> "+12.3%", -0.04 -> "-4.0%". Always carries a sign. */
export function fmtPct(v: Num, decimals = 1): string {
  if (!isNum(v)) return DASH;
  const p = v * 100;
  const a = Math.abs(p);
  const d = a >= 1000 ? 0 : decimals;
  const s = group(a, d);
  if (Number(a.toFixed(d)) === 0) return (0).toFixed(d) + '%';
  return (p > 0 ? '+' : '-') + s + '%';
}

/** Unsigned share: 0.8 -> "80%". */
export function fmtShare(v: Num): string {
  return isNum(v) ? Math.round(v * 100) + '%' : DASH;
}

export function fmtFixed(v: Num, decimals = 1): string {
  return isNum(v) ? v.toFixed(decimals) : DASH;
}

/** CSS class for a signed value: "up", "down" or "flat". */
export function signClass(v: Num): 'up' | 'down' | 'flat' {
  if (!isNum(v) || v === 0) return 'flat';
  return v > 0 ? 'up' : 'down';
}

function group(v: number, decimals: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Unix seconds -> "2024-12-30" in Asia/Tbilisi. */
export function fmtDate(t: Num): string {
  return isNum(t) ? dayFmt.format(new Date(t * 1000)) : DASH;
}

/** Unix seconds -> "14:00" if same Tbilisi day as `now`, else "2024-12-30 14:00". */
export function fmtTime(t: Num, now?: number): string {
  if (!isNum(t)) return DASH;
  const d = new Date(t * 1000);
  const time = timeFmt.format(d);
  if (isNum(now) && dayFmt.format(new Date(now * 1000)) === dayFmt.format(d)) return time;
  return `${dayFmt.format(d)} ${time}`;
}

/** Seconds -> "1 h 20 min", "3 d 4 h", "45 min". */
export function fmtDuration(sec: Num): string {
  if (!isNum(sec)) return DASH;
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return h > 0 ? `${d} ${T.d} ${h} ${T.h}` : `${d} ${T.d}`;
  if (h > 0) return m > 0 ? `${h} ${T.h} ${m} ${T.min}` : `${h} ${T.h}`;
  return `${m} ${T.min}`;
}

/** "as of 14:00, 1 h 20 min ago". */
export function fmtAsOf(t: Num, now: number): string {
  if (!isNum(t)) return T.noData;
  const ago = now - t;
  return T.asOf(fmtTime(t, now), ago < 60 ? T.justNow : T.ago(fmtDuration(ago)));
}

/** League age in days -> "day 12.5". */
export function fmtAgeDays(days: Num): string {
  return isNum(days) ? T.day(days < 10 ? days.toFixed(1) : String(Math.floor(days))) : DASH;
}

/** "4/5" from a share of n. */
export function fmtAgree(agree: Num, n: Num): string {
  if (!isNum(agree) || !isNum(n) || n <= 0) return DASH;
  return `${Math.round(agree * n)}/${n}`;
}

/** Tooltip for a past-league prior on asking prices. */
export function priorTip(p: { median: number; lo: number; hi: number; n: number; agree: number; excluded: number; from: string; to: string } | null | undefined): string {
  if (!p) return T.noPrior;
  return T.priorHead(fmtPct(p.median, 0), p.from, p.to)
    + '\n' + T.priorRange(fmtPct(p.lo, 0), fmtPct(p.hi, 0), p.n, Math.round(p.agree * p.n))
    + (p.excluded > 0 ? T.priorExcluded(p.excluded) : '');
}
