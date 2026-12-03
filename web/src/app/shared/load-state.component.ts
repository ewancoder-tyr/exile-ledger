import { ChangeDetectionStrategy, Component, TemplateRef, contentChild, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Resource } from '@angular/core';
import { ApiError } from '../api/api.service';
import { GoreLoaderComponent } from './gore-loader.component';
import { dict } from '../core/i18n';

const T = dict({
  en: {
    unauthorized: 'You are not signed in (or your session ended). Sign in from the header to see this.',
    failed: (msg: string) => `Could not load: ${msg}`,
    empty: 'No data yet. The backfill may still be running.',
  },
  ru: {
    unauthorized: 'Вы не вошли (или сессия закончилась). Войдите через кнопку в шапке, чтобы увидеть это.',
    failed: (msg) => `Не удалось загрузить: ${msg}`,
    empty: 'Данных пока нет. Возможно, загрузка истории ещё идёт.',
  },
});

/**
 * Loading / error / empty states for a resource. The content goes in an <ng-template> and is
 * instantiated only when the resource has a value and `empty` is false, so it may assume data.
 */
@Component({
  selector: 'app-load-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, GoreLoaderComponent],
  template: `
    @if (res().error(); as e) {
      @if (unauthorized(e)) {
        <div class="state error">{{ t.unauthorized }}</div>
      } @else {
        <div class="state error">{{ t.failed(message(e)) }}</div>
      }
    } @else if (res().isLoading() && !res().hasValue()) {
      <app-gore-loader />
    } @else if (res().hasValue() && !empty()) {
      <ng-container [ngTemplateOutlet]="tpl() ?? null" />
    } @else if (res().hasValue()) {
      <div class="state empty">{{ emptyText() }}</div>
    }
  `,
})
export class LoadStateComponent {
  readonly res = input.required<Resource<unknown>>();
  readonly empty = input(false);
  readonly emptyText = input(T.empty);
  protected readonly t = T;
  protected readonly tpl = contentChild(TemplateRef);
  protected readonly message = (e: unknown) => (e instanceof Error ? e.message : String(e));
  protected readonly unauthorized = (e: unknown) => e instanceof ApiError && e.unauthorized;
}
