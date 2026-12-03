import { ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, Injectable, Signal, computed, inject, input, signal } from '@angular/core';
import { ViewService } from '../core/view.service';
import { dict, plural } from '../core/i18n';

const T = dict({
  en: {
    pickTip: 'Pick the columns this table shows in Focus mode',
    fullTip: 'Full mode shows every column',
    columns: 'columns',
    dialog: 'Columns',
    fullNote: 'Full mode shows every column and every row. Switch to Focus to show only the columns you pick here (noise columns start hidden).',
    detail: 'detail',
    defaults: 'defaults',
    toFocus: 'switch to Focus',
    focus: 'Focus:',
    hidden: (n: number, why: string) => `${n} row${n === 1 ? '' : 's'} hidden (${why}).`,
    showAll: 'show everything',
  },
  ru: {
    pickTip: 'Выберите столбцы, которые эта таблица показывает в режиме «Фокус»',
    fullTip: 'Режим «Все данные» показывает все столбцы',
    columns: 'столбцы',
    dialog: 'Столбцы',
    fullNote: 'Режим «Все данные» показывает все столбцы и все строки. Переключитесь на «Фокус», чтобы видеть только выбранные здесь столбцы (второстепенные сначала скрыты).',
    detail: 'детали',
    defaults: 'по умолчанию',
    toFocus: 'включить «Фокус»',
    focus: 'Фокус:',
    hidden: (n, why) => `${plural(n, 'скрыта', 'скрыты', 'скрыто')} ${n} ${plural(n, 'строка', 'строки', 'строк')} (${why}).`,
    showAll: 'показать всё',
  },
});

/** A table column. `noise` columns are hidden in Focus mode until the reader turns them on. */
export interface ColDef { key: string; label: string; noise?: boolean; tip?: string }

const KEY = 'view.cols';

/**
 * Which columns each table shows. Full mode: every column, always. Focus mode: what the reader picked per table, by
 * default everything but the `noise` columns. Picks are kept in this browser.
 */
@Injectable({ providedIn: 'root' })
export class ColumnsService {
  private readonly view = inject(ViewService);
  private readonly doc = inject(DOCUMENT);
  /** Per table: the keys hidden in Focus mode (absent = the table's defaults). */
  private readonly hidden = signal<Record<string, string[]>>(this.load());

  /** The visible column keys of one table (a set; use `has`). */
  visible(table: string, defs: readonly ColDef[]): Signal<ReadonlySet<string>> {
    return computed(() => {
      if (!this.view.focus()) return new Set(defs.map((d) => d.key));
      const hidden = new Set(this.hidden()[table] ?? defs.filter((d) => d.noise).map((d) => d.key));
      return new Set(defs.filter((d) => !hidden.has(d.key)).map((d) => d.key));
    });
  }

  isHidden(table: string, defs: readonly ColDef[], key: string): boolean {
    return (this.hidden()[table] ?? defs.filter((d) => d.noise).map((d) => d.key)).includes(key);
  }

  toggle(table: string, defs: readonly ColDef[], key: string): void {
    const cur = this.hidden()[table] ?? defs.filter((d) => d.noise).map((d) => d.key);
    this.save({ ...this.hidden(), [table]: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] });
  }

  reset(table: string): void {
    const next = { ...this.hidden() };
    delete next[table];
    this.save(next);
  }

  private save(v: Record<string, string[]>): void {
    this.hidden.set(v);
    try { this.doc.defaultView?.localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  }

  private load(): Record<string, string[]> {
    try {
      const v = JSON.parse(this.doc.defaultView?.localStorage.getItem(KEY) ?? 'null') as unknown;
      return v && typeof v === 'object' ? (v as Record<string, string[]>) : {};
    } catch { return {}; }
  }
}

/**
 * "Columns" button for a table: in Focus mode a checklist of its columns (noise ones marked); in Full mode it says every
 * column is shown and offers Focus.
 */
@Component({
  selector: 'app-columns',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { position: relative; display: inline-block; }
    .btn { font: .75rem var(--mono); padding: 2px 9px; }
    .pop { position: absolute; z-index: 30; right: 0; top: calc(100% + 4px); min-width: 240px; max-height: 60vh; overflow: auto;
      background: var(--panel); border: 1px solid var(--border); border-radius: 4px; box-shadow: 0 6px 18px var(--shadow); padding: 8px 10px; }
    .pop label { display: flex; gap: 6px; align-items: center; padding: 2px 0; font-size: .75rem; cursor: pointer; }
    .pop .noise { color: var(--muted); font-size: .625rem; margin-left: auto; }
    .pop .foot { display: flex; gap: 8px; justify-content: space-between; margin-top: 6px; border-top: 1px solid var(--row-line); padding-top: 6px; }
    .pop p { margin: 0 0 6px; font-size: .75rem; color: var(--muted); }
  `,
  host: { '(document:click)': 'outside($event)' },
  template: `
    <button type="button" class="btn" (click)="open.set(!open())" [attr.aria-expanded]="open()"
      [title]="view.focus() ? t.pickTip : t.fullTip">
      {{ t.columns }} {{ shownCount() }}/{{ defs().length }} ▾</button>
    @if (open()) {
      <div class="pop" role="dialog" [attr.aria-label]="t.dialog">
        @if (!view.focus()) {
          <p>{{ t.fullNote }}</p>
        }
        @for (d of defs(); track d.key) {
          <label [title]="d.tip ?? ''"><input type="checkbox" [checked]="!cols.isHidden(table(), defs(), d.key)"
            (change)="cols.toggle(table(), defs(), d.key)" />{{ d.label }}@if (d.noise) { <span class="noise">{{ t.detail }}</span> }</label>
        }
        <div class="foot">
          <button type="button" (click)="cols.reset(table())">{{ t.defaults }}</button>
          @if (!view.focus()) { <button type="button" (click)="view.setMode('focus')">{{ t.toFocus }}</button> }
        </div>
      </div>
    }
  `,
})
export class ColumnsComponent {
  readonly table = input.required<string>();
  readonly defs = input.required<readonly ColDef[]>();
  protected readonly cols = inject(ColumnsService);
  protected readonly view = inject(ViewService);
  protected readonly open = signal(false);
  protected readonly t = T;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly shownCount = computed(() =>
    this.view.focus() ? this.defs().filter((d) => !this.cols.isHidden(this.table(), this.defs(), d.key)).length : this.defs().length);
  protected outside(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node | null)) this.open.set(false);
  }
}

/**
 * The Focus-mode line over a table: how many rows the rules hid and why, with a one-click way back to everything.
 * Renders nothing in Full mode or when nothing is hidden.
 */
@Component({
  selector: 'app-focus-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .n { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; font-size: .75rem; color: var(--muted); margin: 0 0 6px;
      border-left: 3px solid var(--accent-border); padding: 2px 8px; }
    .n button { font-size: .6875rem; padding: 1px 8px; }
  `,
  template: `
    @if (view.focus() && hidden() > 0) {
      <div class="n" role="status">
        <span><strong>{{ t.focus }}</strong> {{ t.hidden(hidden(), why()) }}</span>
        <button type="button" (click)="view.setMode('full')">{{ t.showAll }}</button>
      </div>
    }
  `,
})
export class FocusNoteComponent {
  readonly hidden = input.required<number>();
  readonly why = input.required<string>();
  protected readonly view = inject(ViewService);
  protected readonly t = T;
}
