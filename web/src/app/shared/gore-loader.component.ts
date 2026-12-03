import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { dict } from '../core/i18n';

/** Grim captions, one every couple of seconds while something loads. */
export const GORE_LINES: readonly string[] = dict<readonly string[]>({
  en: [
    'Harvesting entrails…',
    'Bleeding the market dry…',
    'Reading the omens in the viscera…',
    'Feeding the Vaal altar…',
    'Draining the Breach…',
    'Stitching the corpses back together…',
    'Counting teeth in the Merchant tab…',
    'Sacrificing a Chaos Orb…',
    'Weighing hearts against Divines…',
    'Prying open the reliquary…',
  ],
  ru: [
    'Собираем потроха…',
    'Пускаем рынку кровь…',
    'Гадаем по внутренностям…',
    'Кормим алтарь Ваал…',
    'Осушаем Разлом…',
    'Сшиваем трупы обратно…',
    'Пересчитываем зубы во вкладке торговца…',
    'Приносим в жертву Chaos Orb…',
    'Взвешиваем сердца против Divine…',
    'Вскрываем реликварий…',
  ],
});

/**
 * Loading indicator in the game's flesh-and-ritual style: a veined, beating heart of blood inside a slowly turning
 * rune circle, dripping, with a grim caption. Pure SVG and CSS; still under prefers-reduced-motion.
 */
@Component({
  selector: 'app-gore-loader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="gore" role="status" aria-live="polite" [attr.aria-label]="label()">
      <svg viewBox="0 0 120 140" aria-hidden="true">
        <defs>
          <radialGradient id="gore-core" cx="42%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#ff6a5c" />
            <stop offset="35%" stop-color="#b3141c" />
            <stop offset="75%" stop-color="#5a0a0e" />
            <stop offset="100%" stop-color="#220405" />
          </radialGradient>
          <radialGradient id="gore-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#c1121f" stop-opacity="0.55" />
            <stop offset="100%" stop-color="#c1121f" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="gore-drop" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#9e0f17" />
            <stop offset="100%" stop-color="#4a0508" />
          </linearGradient>
        </defs>
        <circle class="glow" cx="60" cy="60" r="56" fill="url(#gore-glow)" />
        <!-- rune circle -->
        <g class="runes">
          <circle cx="60" cy="60" r="50" fill="none" stroke="var(--rule-hi)" stroke-width="1.2" stroke-dasharray="2 5 9 5" opacity="0.8" />
          <circle cx="60" cy="60" r="45" fill="none" stroke="var(--rule)" stroke-width="0.6" opacity="0.7" />
          @for (a of runeAngles; track a) {
            <path [attr.transform]="'rotate(' + a + ' 60 60)'" d="M60 7 l3 5 -3 5 -3 -5z" fill="var(--rule-hi)" opacity="0.85" />
          }
        </g>
        <!-- sinew: wet strands tying the heart to the ring -->
        <g class="sinew" fill="none" stroke="#6e0b12" stroke-linecap="round">
          <path d="M44 40 C36 32 30 26 24 22" stroke-width="2.2" />
          <path d="M78 41 C86 33 92 28 97 24" stroke-width="1.8" />
          <path d="M83 76 C91 83 95 88 99 94" stroke-width="2" />
          <path d="M38 79 C31 86 27 91 22 96" stroke-width="2.4" />
          <path d="M60 30 C61 22 59 17 60 11" stroke-width="1.4" />
        </g>
        <g class="spatter" fill="#7d0c13">
          <circle cx="18" cy="40" r="2.2" /><circle cx="14" cy="46" r="1.1" /><circle cx="104" cy="58" r="1.8" />
          <circle cx="108" cy="52" r="0.9" /><circle cx="27" cy="104" r="1.5" /><circle cx="96" cy="108" r="2.4" />
          <path d="M101 30 q4 -2 6 1 q-3 3 -6 -1z" /><path d="M10 72 q3 3 1 6 q-4 -2 -1 -6z" />
        </g>
        <g class="counter">
          <circle cx="60" cy="60" r="38" fill="none" stroke="#7a0f14" stroke-width="1.6" stroke-dasharray="1 7" opacity="0.9" />
        </g>
        <!-- the heart: a lumpy orb with crawling veins -->
        <g class="heart">
          <path d="M60 31 C77 30 90 44 89 60 C90 77 76 90 60 89 C43 91 30 78 31 61 C29 45 43 32 60 31Z" fill="url(#gore-core)" />
          <g class="veins" fill="none" stroke="#2a0306" stroke-linecap="round">
            <path d="M60 60 C55 52 49 49 41 47" stroke-width="2" />
            <path d="M60 60 C66 51 72 47 80 46" stroke-width="1.6" />
            <path d="M60 60 C63 69 70 75 77 79" stroke-width="2.2" />
            <path d="M60 60 C54 68 47 72 40 74" stroke-width="1.5" />
            <path d="M49 49 C47 42 50 37 52 34" stroke-width="1" />
            <path d="M70 74 C75 73 81 69 85 66" stroke-width="1" />
          </g>
          <ellipse cx="50" cy="45" rx="7" ry="4" fill="#ffd0c8" opacity="0.25" transform="rotate(-30 50 45)" />
        </g>
        <!-- blood that gathers under the heart and falls -->
        <path class="bead" d="M60 86 c2 3 3 5 3 7 a3 3 0 0 1 -6 0 c0 -2 1 -4 3 -7z" fill="url(#gore-drop)" />
        <path class="drop" d="M60 92 c3 5 5 8 5 11 a5 5 0 0 1 -10 0 c0 -3 2 -6 5 -11z" fill="url(#gore-drop)" />
        <ellipse class="pool" cx="60" cy="134" rx="14" ry="2.6" fill="#5a0a0e" />
      </svg>
      <span class="caption">{{ label() }}</span>
    </div>
  `,
  styles: `
    :host { display: block; }
    .gore { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px 0 22px; }
    svg { width: 150px; height: 175px; overflow: visible; filter: drop-shadow(0 0 10px rgba(160, 10, 20, 0.35)); }
    .caption { font: italic .875rem var(--serif, Georgia, serif); color: var(--blood-text); letter-spacing: 0.04em;
      text-shadow: 0 0 6px rgba(160, 10, 20, 0.5); min-height: 1.3em; animation: flicker 2.2s ease-in-out infinite; }
    .runes { transform-origin: 60px 60px; animation: spin 14s linear infinite; }
    .counter { transform-origin: 60px 60px; animation: spin 7s linear infinite reverse; }
    .heart { transform-origin: 60px 62px; animation: beat 1.15s ease-in-out infinite; }
    .veins path { stroke-dasharray: 3 2; animation: crawl 1.6s linear infinite; }
    .sinew path { stroke-dasharray: 5 2 1 2; animation: crawl 2.4s linear infinite reverse; opacity: 0.9; }
    .spatter { opacity: 0.8; }
    .glow { transform-origin: 60px 60px; animation: glow 1.15s ease-in-out infinite; }
    .bead { transform-origin: 60px 86px; animation: bead 2.3s ease-in infinite; }
    .drop { animation: drop 2.3s cubic-bezier(0.5, 0, 0.9, 0.6) infinite; opacity: 0; }
    .pool { transform-origin: 60px 134px; animation: pool 2.3s ease-out infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes beat {
      0%, 100% { transform: scale(1); }
      12% { transform: scale(1.09); }
      24% { transform: scale(0.98); }
      36% { transform: scale(1.05); }
      55% { transform: scale(1); }
    }
    @keyframes glow { 0%, 100% { opacity: 0.5; transform: scale(0.95); } 12% { opacity: 1; transform: scale(1.06); } 40% { opacity: 0.7; } }
    @keyframes crawl { to { stroke-dashoffset: -10; } }
    @keyframes bead { 0% { transform: scaleY(0.2); opacity: 0; } 30% { opacity: 1; } 55% { transform: scaleY(1.2); opacity: 1; } 60%, 100% { transform: scaleY(0.2); opacity: 0; } }
    @keyframes drop { 0%, 55% { transform: translateY(0); opacity: 0; } 58% { opacity: 1; } 92% { transform: translateY(32px) scaleY(1.15); opacity: 1; } 100% { transform: translateY(36px) scale(1.4, 0.3); opacity: 0; } }
    @keyframes pool { 0%, 90% { transform: scaleX(0.85); opacity: 0.55; } 95% { transform: scaleX(1.25); opacity: 0.95; } 100% { transform: scaleX(1); opacity: 0.7; } }
    @keyframes flicker { 0%, 100% { opacity: 0.85; } 45% { opacity: 1; } 50% { opacity: 0.55; } 55% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) {
      .runes, .counter, .heart, .veins path, .sinew path, .glow, .bead, .drop, .pool, .caption { animation: none; }
      .drop { opacity: 0; }
    }
  `,
})
export class GoreLoaderComponent {
  /** Fixed caption; when unset, grim captions take turns. */
  readonly text = input<string | null>(null);
  protected readonly runeAngles = [0, 45, 90, 135, 180, 225, 270, 315];
  private readonly line = signal(GORE_LINES[Math.floor(Math.random() * GORE_LINES.length)]);
  protected readonly label = () => this.text() ?? this.line();

  constructor() {
    let i = GORE_LINES.indexOf(this.line());
    const timer = setInterval(() => { i = (i + 1) % GORE_LINES.length; this.line.set(GORE_LINES[i]); }, 2300);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
