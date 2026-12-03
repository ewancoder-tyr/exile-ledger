import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DensityService } from '../core/density.service';

/** Tiny inline SVG line. Colour shows direction (last vs first); the table next to it carries the signed number. */
@Component({
  selector: 'app-spark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (path(); as p) {
      <svg [attr.width]="width() * density.scale()" [attr.height]="height() * density.scale()" [attr.viewBox]="'0 0 ' + width() + ' ' + height()" aria-hidden="true">
        <path [attr.d]="p" fill="none" [attr.stroke]="color()" stroke-width="1.2" stroke-linejoin="round" />
      </svg>
    } @else {
      <span class="muted">—</span>
    }
  `,
  styles: `:host { display: inline-block; line-height: 0; vertical-align: middle; }`,
})
export class SparklineComponent {
  readonly values = input<readonly number[] | null | undefined>([]);
  readonly width = input(80);
  readonly height = input(20);
  /** Drawn larger in the comfort view; the viewBox keeps the shape. */
  protected readonly density = inject(DensityService);

  private readonly finite = computed(() => (this.values() ?? []).filter((v) => Number.isFinite(v)));

  protected readonly path = computed(() => {
    const v = this.finite();
    if (v.length < 2) return null;
    const w = this.width(), h = this.height(), pad = 1.5;
    const min = Math.min(...v), max = Math.max(...v);
    const span = max - min || 1;
    return v
      .map((y, i) => {
        const px = (i / (v.length - 1)) * (w - 2 * pad) + pad;
        const py = h - pad - ((y - min) / span) * (h - 2 * pad);
        return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join('');
  });

  protected readonly color = computed(() => {
    const v = this.finite();
    if (v.length < 2) return 'var(--muted)';
    const d = v[v.length - 1] - v[0];
    return d > 0 ? 'var(--up)' : d < 0 ? 'var(--down)' : 'var(--muted)';
  });
}
