import { ChangeDetectionStrategy, Component, input, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ViewService } from '../core/view.service';
import type { MoverRowDto } from '../api/types';
import { signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { TermDirective } from '../help/tip';
import { PoedbLinkComponent } from './poedb-link.component';
import { SparklineComponent } from './sparkline.component';
import { dict } from '../core/i18n';
import { PriceTipDirective } from './price-tip.directive';
import { O, U } from '../core/unit';

const T = dict({
  en: {
    item: 'Item',
    chgNote: (w: string) => `Change over the last ${w}: median price over the last 6h vs around ${w} ago.`,
    volTip: (w: string) => `${w} traded value in {U}`,
    vol: 'Vol ({U})',
    inEx: 'measured in {O}',
    inDiv: 'measured in {U}',
    hours: (n: number) => `${n} hours with trades`,
    empty: 'no items yet',
  },
  ru: {
    item: 'Предмет',
    chgNote: (w) => `Изменение за последние ${w}: медианная цена за последние 6ч против цены примерно ${w} назад.`,
    volTip: (w) => `Оборот за ${w} в {U}`,
    vol: 'Объём ({U})',
    inEx: 'измерено в {O}',
    inDiv: 'измерено в {U}',
    hours: (n) => `Часов со сделками: ${n}`,
    empty: 'пока нет предметов',
  },
});

/** Compact item list for the overview (gainers, losers, volume leaders). */
@Component({
  selector: 'app-movers-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, PoedbLinkComponent, SparklineComponent, TermDirective, ...FORMAT_PIPES],
  template: `
    <div class="table-wrap">
    <table class="grid compact">
      <thead>
        <tr><th>{{ t.item }}</th><th class="num" [appTerm]="u.toLowerCase()">{{ u }}</th><th class="num" [appTerm]="o.toLowerCase()">{{ o }}</th><th class="num" appTerm="chg" [termNote]="t.chgNote(window())">{{ window() }}</th><th class="num" appTerm="vol24h" [title]="t.volTip(window())">{{ t.vol }}</th><th appTerm="spark">7d</th></tr>
      </thead>
      <tbody>
        @for (r of rows(); track r.itemId) {
          <tr>
            <td class="name"><app-poedb-link class="end" [name]="r.name" /><a [routerLink]="['/item', r.itemId]" [queryParams]="view.q()">{{ r.name }}</a></td>
            <td class="num" [appPrice]="r.priceDiv">{{ r.priceDiv | price }}</td>
            <td class="num" [appPrice]="r.priceEx" priceIn="other">{{ r.priceEx | price }}</td>
            <td class="num" [class]="sign(r.change)" [title]="r.pricedInEx ? t.inEx : t.inDiv">{{ r.change | pct }}</td>
            <td class="num" [title]="t.hours(r.hoursTraded)">{{ r.volDiv | compact }}</td>
            <td><app-spark [values]="r.spark" [width]="60" /></td>
          </tr>
        } @empty {
          <tr><td colspan="6" class="muted">{{ t.empty }}</td></tr>
        }
      </tbody>
    </table>
    </div>
  `,
  styles: `:host table.grid td.name { max-width: 170px; } :host table.grid th, :host table.grid td { padding: 3px 4px; }`,
})
export class MoversTableComponent {
  readonly rows = input.required<readonly MoverRowDto[]>();
  readonly window = input('24h');
  readonly leagueId = input<number | null>(null);
  /** Item links keep only an explicitly picked league or span (automatic stays automatic). */
  protected readonly view = inject(ViewService);
  protected readonly sign = signClass;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
}
