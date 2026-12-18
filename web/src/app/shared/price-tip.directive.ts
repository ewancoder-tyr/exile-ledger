import { Directive, computed, inject, input } from '@angular/core';
import { fmtPrice, isNum } from '../core/format';
import { dict } from '../core/i18n';
import { OTHER, THIRD, UNIT, type UnitCode, inAllUnits, shortOf } from '../core/unit';
import { RatesService } from '../core/rates.service';

const T = dict({
  en: { same: 'The same in all three:' },
  ru: { same: 'То же во всех трёх:' },
});

/** The order the three anchors are listed in: the site's unit first. */
const ORDER: readonly UnitCode[] = [UNIT, OTHER, THIRD];

/** "≈ 0.07 Chaos · 0.96 Ex · 0.0036 Div": a value in every anchor currency, at today's rates. */
export function allUnitsText(v: number | null | undefined, from: UnitCode, rates: { exPerDiv?: number | null; chaosPerDiv?: number | null }): string | null {
  if (!isNum(v)) return null;
  const all = inAllUnits(v, from, { exPerDiv: rates.exPerDiv, chaosPerDiv: rates.chaosPerDiv });
  const parts = ORDER.filter((u) => all[u] !== null).map((u) => `${fmtPrice(all[u])} ${shortOf(u)}`);
  return parts.length < 2 ? null : `${T.same} ${parts.join(' · ')}`;
}

/**
 * Hovering a price shows it in Divine, Exalted and Chaos at once (today's rates). `[appPrice]` is the value; it is in the
 * site's unit unless `priceIn` says otherwise ('other' for the "…Ex" partner fields, or a unit code). `priceNote` keeps a
 * tooltip the element already had, above the line.
 */
@Directive({
  selector: '[appPrice]',
  host: { '[attr.title]': 'title()' },
})
export class PriceTipDirective {
  readonly appPrice = input<number | null | undefined>();
  readonly priceIn = input<UnitCode | 'other' | 'third'>(UNIT);
  readonly priceNote = input<string | null | undefined>();
  private readonly rates = inject(RatesService).rates;
  protected readonly title = computed(() => {
    const p = this.priceIn();
    const from: UnitCode = p === 'other' ? OTHER : p === 'third' ? THIRD : p;
    const line = allUnitsText(this.appPrice(), from, this.rates());
    const note = this.priceNote();
    return [note, line].filter((s) => !!s).join('\n') || null;
  });
}
