// Test fixture: an AccuracyDto shaped like the real currency day 0–3 → day 7–14 row.
import type { AccuracyDto } from '../api/types';

export function acc(over: Partial<AccuracyDto> = {}): AccuracyDto {
  return {
    kind: 'currency', mode: 'loo', from: 'day 0–3', to: 'day 7–14', predictions: 2104, leagues: 5, directionHit: 0.78,
    confident: 1412, confidentHit: 0.8265, coverage: 0.43, errP10: -0.667, errMedian: -0.015, errP90: 2.026, medianAbsError: 0.64,
    buys: 50, buyHit: 0.9, buyMedianGain: 1.61, buyWorstGain: -0.82, sells: 50, sellHit: 0.88, sellMedianSaved: 0.8,
    currencyCalls: 7, currencyHit: 0.71, holdSwitches: 4, holdSwitchWins: 3, holdSwitchMedianNet: 1.45,
    summary: 'Checked on 5 past leagues: the direction was right 78%.', ...over,
  };
}
