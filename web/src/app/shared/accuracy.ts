// Display text for the cross-league backtest (AccuracyDto). Only formatting: every rate and band arrives from the API.
import type { AccuracyDto } from '../api/types';
import { fmtPct, fmtShare, isNum } from '../core/format';
import { dict, plural } from '../core/i18n';

const T = dict({
  en: {
    caution: 'Few past leagues: rough rates, and 1.0 may behave differently from all of them.',
    allSpans: 'all spans',
    kOfN: (k: number, n: number) => `${k} of ${n}`,
    right: (r: string) => `right ${r}`,
    bandSentence: (span: string, lo: string, hi: string) => `80% of past predictions like this (${span}) landed between ${lo} and ${hi} of the predicted price.`,
    holdBeat: (w: number, n: number) => `"hold X instead of Divines" beat Divines ${w} of ${n}`,
    medianAfterCosts: (m: string) => `median ${m} after costs`,
    landed: (band: string) => `80% landed ${band} of the prediction`,
    leagues: (n: number) => `${n} league${n === 1 ? '' : 's'}`,
    modeForward: 'earlier leagues only',
    modeLoo: 'each league predicted from the other leagues',
    kindUnique: 'uniques (asking prices)',
    kindCurrency: 'currency exchange',
  },
  ru: {
    caution: 'Прошлых лиг мало: доли приблизительные, и 1.0 может вести себя иначе, чем любая из них.',
    allSpans: 'все периоды',
    kOfN: (k, n) => `${k} из ${n}`,
    right: (r) => `верно ${r}`,
    bandSentence: (span, lo, hi) => `80% прошлых прогнозов такого рода (${span}) оказались в пределах от ${lo} до ${hi} от прогнозной цены.`,
    holdBeat: (w, n) => `«держать X вместо Divine» обыграло Divine в ${w} из ${n}`,
    medianAfterCosts: (m) => `медиана ${m} после издержек`,
    landed: (band) => `80% в пределах ${band} от прогноза`,
    leagues: (n) => `${n} ${plural(n, 'лига', 'лиги', 'лиг')}`,
    modeForward: 'только по более ранним лигам',
    modeLoo: 'каждая лига предсказана по остальным',
    kindUnique: 'уникальные предметы (запрашиваемые цены)',
    kindCurrency: 'биржа валют',
  },
});

/** Caution that goes with every track record: the sample is a handful of leagues. */
export const CAUTION = T.caution;

/** Below this many checks a rate is shown as "k of n", and the line carries a "few checks" mark. */
const SMALL_N = 20;

/** Which hit rate a line leads with: the confident calls the advice acts on, or every prediction. */
export type Calls = 'confident' | 'all';

export const spanLabel = (a: Pick<AccuracyDto, 'from' | 'to'>): string =>
  a.from === 'all' && a.to === 'all' ? T.allSpans : `${a.from} → ${a.to}`;

/** "83%" or, for a small count, "5 of 5". */
export function rate(hit: number | null | undefined, n: number): string {
  if (!isNum(hit) || n <= 0) return '—';
  return n < SMALL_N ? T.kOfN(Math.round(hit * n), n) : fmtShare(hit);
}

/** Few leagues or few checks behind the numbers ('hold' counts the hold-switch checks). */
export function smallSample(a: AccuracyDto, focus: 'direction' | 'hold' = 'direction'): boolean {
  if (focus === 'hold' && a.holdSwitches > 0) return a.leagues < 3 || a.holdSwitches < SMALL_N;
  return a.leagues < 3 || a.predictions < SMALL_N;
}

/** Nothing was checked: no predictions with an outcome. */
export function measured(a: AccuracyDto | null | undefined): a is AccuracyDto {
  return !!a && a.predictions > 0 && isNum(a.directionHit);
}

/** "right 83%": the confident calls when asked for and present, else every prediction. */
export function hitText(a: AccuracyDto, calls: Calls = 'confident'): string {
  if (calls === 'confident' && a.confident > 0 && isNum(a.confidentHit)) return T.right(rate(a.confidentHit, a.confident));
  return T.right(rate(a.directionHit, a.predictions));
}

/** "−67%…+203%" (the 80% band of actual ÷ predicted − 1), or null when not measured. */
export function bandRange(a: AccuracyDto | null | undefined): string | null {
  if (!a || !isNum(a.errP10) || !isNum(a.errP90)) return null;
  return `${fmtPct(a.errP10, 0)}…${fmtPct(a.errP90, 0)}`;
}

/** "80% of past predictions like this landed between −67% and +203% of the predicted price." */
export function bandSentence(a: AccuracyDto | null | undefined): string {
  if (!a || !isNum(a.errP10) || !isNum(a.errP90)) return '';
  return T.bandSentence(spanLabel(a), fmtPct(a.errP10, 0), fmtPct(a.errP90, 0));
}

/** A tooltip line with a margin appended: "<base>\n<band sentence>". */
export function withBand(base: string, a: AccuracyDto | null | undefined): string {
  const b = bandSentence(a);
  return b ? (base ? `${base}\n${b}` : b) : base;
}

/** The compact line after "Track record:". */
export function accuracyLine(a: AccuracyDto, focus: 'direction' | 'hold' = 'direction', calls: Calls = 'confident'): string {
  const parts: string[] = [];
  if (focus === 'hold' && a.holdSwitches > 0) {
    parts.push(T.holdBeat(a.holdSwitchWins, a.holdSwitches));
    if (isNum(a.holdSwitchMedianNet)) parts.push(T.medianAfterCosts(fmtPct(a.holdSwitchMedianNet, 0)));
  } else {
    parts.push(hitText(a, calls));
    const band = bandRange(a);
    if (band) parts.push(T.landed(band));
  }
  parts.push(T.leagues(a.leagues));
  return parts.join(' · ');
}

/** Tooltip for the line: the API's sentence, the span and mode, and the caution. */
export function accuracyTip(a: AccuracyDto): string {
  const mode = a.mode === 'forward' ? T.modeForward : T.modeLoo;
  return `${a.summary}\n${spanLabel(a)}, ${a.kind === 'unique' ? T.kindUnique : T.kindCurrency}; ${mode}.\n${CAUTION}`;
}

/** The span row for a kind, mode and phase pair, from GET /api/backtest. */
export function findSpan(spans: readonly AccuracyDto[] | null | undefined, kind: string, mode: string, from: string, to: string): AccuracyDto | null {
  return (spans ?? []).find((s) => s.kind === kind && s.mode === mode && s.from === from && s.to === to) ?? null;
}
