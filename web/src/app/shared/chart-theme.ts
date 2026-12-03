import { ColorType, CrosshairMode, LineStyle, type ChartOptions, type DeepPartial } from 'lightweight-charts';

// Lightweight Charts draws on a canvas, which cannot read CSS custom properties. Pages describe colours as
// theme tokens (`var(--c-div)`, optionally with an alpha: `var(--c-ex)/0.45`); this helper resolves them
// against the current theme's CSS variables (styles.scss) right before a chart is drawn.

/** Theme tokens for chart series. Resolve with resolveColor() before handing them to Lightweight Charts. */
export const COLORS = {
  bg: 'var(--chart-bg)', up: 'var(--up)', down: 'var(--down)', div: 'var(--c-div)', ex: 'var(--c-ex)',
  chaos: 'var(--c-chaos)', muted: 'var(--c-muted)', band: 'var(--c-band)', current: 'var(--c-current)', mark: 'var(--c-mark)',
} as const;

export const PAST_COUNT = 8;
/** One of the theme's distinct colours for past leagues. */
export const pastColor = (i: number): string => `var(--c-past-${((i % PAST_COUNT) + PAST_COUNT) % PAST_COUNT})`;
/** A token with an alpha: tint(COLORS.ex, 0.45). */
export const tint = (token: string, alpha: number): string => `${token}/${alpha}`;

/** Values used when a variable is missing (unit tests, or a stylesheet that failed to load): the dark theme. */
const FALLBACK: Record<string, string> = {
  '--chart-bg': '#17130f', '--chart-text': '#a39684', '--chart-grid': '#241d17', '--chart-border': '#3d3127',
  '--chart-crosshair': '#7a5f37', '--up': '#5fc46e', '--down': '#ff8a65', '--c-div': '#d8ad5e', '--c-ex': '#86aee6',
  '--c-chaos': '#c39be8', '--c-muted': '#8a7f71', '--c-band': 'rgba(216,173,94,0.16)', '--c-current': '#e5483c', '--c-mark': '#b89860',
  '--c-past-0': '#9db4c9', '--c-past-1': '#b893e0', '--c-past-2': '#6cc4b0', '--c-past-3': '#e09a5a',
  '--c-past-4': '#e58fb8', '--c-past-5': '#8fc0ef', '--c-past-6': '#9ccf74', '--c-past-7': '#d9c27a',
};

export interface ChartTheme {
  bg: string; text: string; grid: string; border: string; crosshair: string; up: string; down: string;
  /** Resolves any theme token (or passes a literal colour through). */
  color: (c: string) => string;
}

type Root = Pick<Element, 'ownerDocument'> & Element;

function rootEl(el?: Element | null): Root | null {
  if (el) return el as Root;
  return typeof document === 'undefined' ? null : document.documentElement;
}

/** Reads one CSS variable from the root element (theme variables live on :root). */
export function cssVar(name: string, el?: Element | null): string {
  const root = rootEl(el);
  let v = '';
  try {
    const view = root?.ownerDocument?.defaultView;
    if (root && view) v = view.getComputedStyle(root).getPropertyValue(name).trim();
  } catch { /* no layout engine */ }
  return v || FALLBACK[name] || '';
}

const TOKEN = /^var\((--[\w-]+)\)(?:\/([\d.]+))?$/;

/** `var(--x)` or `var(--x)/0.4` -> a concrete colour; anything else is returned unchanged. */
export function resolveColor(c: string, el?: Element | null): string {
  const m = TOKEN.exec(c.trim());
  if (!m) return c;
  const base = cssVar(m[1], el);
  return m[2] === undefined ? base : withAlpha(base, Number(m[2]));
}

/** Applies an alpha to #rgb, #rrggbb or rgb()/rgba() (an existing alpha is multiplied). */
export function withAlpha(color: string, alpha: number): string {
  const c = color.trim();
  let r: number, g: number, b: number, a = 1;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((x) => x + x).join('') : hex[1];
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if (fn) {
    [r, g, b] = [fn[1], fn[2], fn[3]].map(Number);
    if (fn[4] !== undefined) a = Number(fn[4]);
  } else {
    return c;
  }
  return `rgba(${r},${g},${b},${+(a * alpha).toFixed(3)})`;
}

/** The current theme's chart colours, read from the CSS variables. */
export function readChartTheme(el?: Element | null): ChartTheme {
  const v = (n: string) => cssVar(n, el);
  return {
    bg: v('--chart-bg'), text: v('--chart-text'), grid: v('--chart-grid'), border: v('--chart-border'),
    crosshair: v('--chart-crosshair'), up: v('--up'), down: v('--down'),
    color: (c) => resolveColor(c, el),
  };
}

/** Theme part of the chart options: apply to every chart, and again when the theme changes. */
export function themeOptions(t: ChartTheme): DeepPartial<ChartOptions> {
  const line = { color: t.crosshair, style: LineStyle.Dashed, labelBackgroundColor: t.border };
  return {
    // No logo on the chart: the footer credits TradingView with a link, as its licence (NOTICE) asks.
    layout: { background: { type: ColorType.Solid, color: t.bg }, textColor: t.text, panes: { separatorColor: t.border }, attributionLogo: false },
    grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } },
    crosshair: { mode: CrosshairMode.Normal, vertLine: line, horzLine: line },
    rightPriceScale: { borderColor: t.border },
    timeScale: { borderColor: t.border },
  };
}
