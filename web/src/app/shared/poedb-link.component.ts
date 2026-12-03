import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { poe2dbUrl } from '../core/poedb';
import { dict } from '../core/i18n';

const T = dict({
  en: { open: 'Open on poe2db', openItem: (name: string) => `Open ${name} on poe2db` },
  ru: { open: 'Открыть на poe2db', openItem: (name) => `Открыть ${name} на poe2db` },
});

/**
 * Small external link to the item's poe2db page, opened in a new tab. Shows an external-link icon,
 * or whatever is projected into it (e.g. the item's icon image). Clicks never reach the row underneath,
 * so a clickable row or the in-app name link keeps its own behaviour.
 */
@Component({
  selector: 'app-poedb-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<a class="poedb" [attr.href]="url()" [attr.target]="url() ? '_blank' : null" [attr.rel]="url() ? 'noopener noreferrer' : null"
      [attr.title]="url() ? t.open : null" [attr.aria-label]="url() ? t.openItem(name() ?? '') : null"
      (click)="$event.stopPropagation()"><ng-content>
        <svg class="ext" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" focusable="false">
          <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
            d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" />
        </svg>
      </ng-content></a>`,
  styles: `
    :host { display: inline; }
    a.poedb { color: var(--muted); }
    a.poedb[href]:hover { color: var(--accent); text-decoration: none; }
    svg.ext { margin: 0 2px 0 4px; vertical-align: -1px; }
  `,
})
export class PoedbLinkComponent {
  protected readonly t = T;
  /** English item name as shown in game. */
  readonly name = input.required<string | null | undefined>();
  protected readonly url = computed(() => poe2dbUrl(this.name()));
}
