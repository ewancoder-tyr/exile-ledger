// Compound screener filters and view state: parsing, (de)serialisation and matching.
// Pure: no Angular, no storage. The values compared are the API's own display-ready numbers.
import type { ScreenerRowDto } from '../api/types';
import { dict } from './i18n';

export type FilterOp = '<' | '<=' | '>' | '>=' | '=';
export const FILTER_OPS: readonly FilterOp[] = ['<', '<=', '>', '>=', '='];
export const OP_LABEL: Record<FilterOp, string> = { '<': '<', '<=': '≤', '>': '>', '>=': '≥', '=': '=' };

export type FilterField =
  | 'chg1h' | 'chg24h' | 'chg7d' | 'vol24hDiv' | 'hoursTraded24h' | 'stock' | 'stockChg24h' | 'zValue' | 'rsi14'
  | 'confidence' | 'priceDiv' | 'priceEx' | 'dropLevel' | 'priorExpected' | 'priorMedian' | 'priorAgree' | 'priorN';

type FieldLabels = Record<FilterField, string>;
const LABEL = dict<FieldLabels>({
  en: {
    chg1h: '1h %', chg24h: '24h %', chg7d: '7d %', vol24hDiv: 'Vol 24h ({U})', hoursTraded24h: 'Hrs traded', stock: 'Stock',
    stockChg24h: 'Stock 24h %', zValue: 'z', rsi14: 'RSI', confidence: 'Conf.', priceDiv: '{U}', priceEx: '{O}', dropLevel: 'Drop lvl',
    priorExpected: 'Expected %', priorMedian: 'Prior median %', priorAgree: 'Prior agree (0–1)', priorN: 'Prior n',
  },
  ru: {
    chg1h: '1ч %', chg24h: '24ч %', chg7d: '7д %', vol24hDiv: 'Объём 24ч ({U})', hoursTraded24h: 'Часов торгов', stock: 'Запас',
    stockChg24h: 'Запас 24ч %', zValue: 'z', rsi14: 'RSI', confidence: 'Увер.', priceDiv: '{U}', priceEx: '{O}', dropLevel: 'Ур. дропа',
    priorExpected: 'Ожидаемое %', priorMedian: 'Медиана приора %', priorAgree: 'Согласие приора (0–1)', priorN: 'Приор n',
  },
});

/** `pct`: the user types percent (-20 means -20%) while the API value is a fraction (-0.2). */
export const FILTER_FIELDS: Record<FilterField, { label: string; pct?: boolean; get: (r: ScreenerRowDto) => number | null | undefined }> = {
  chg1h: { label: LABEL.chg1h, pct: true, get: (r) => r.row.chg1h },
  chg24h: { label: LABEL.chg24h, pct: true, get: (r) => r.row.chg24h },
  chg7d: { label: LABEL.chg7d, pct: true, get: (r) => r.row.chg7d },
  vol24hDiv: { label: LABEL.vol24hDiv, get: (r) => r.row.vol24hDiv },
  hoursTraded24h: { label: LABEL.hoursTraded24h, get: (r) => r.row.hoursTraded24h },
  stock: { label: LABEL.stock, get: (r) => r.row.stock },
  stockChg24h: { label: LABEL.stockChg24h, pct: true, get: (r) => r.row.stockChg24h },
  zValue: { label: LABEL.zValue, get: (r) => r.row.zValue },
  rsi14: { label: LABEL.rsi14, get: (r) => r.row.rsi14 },
  confidence: { label: LABEL.confidence, get: (r) => r.row.confidence },
  priceDiv: { label: LABEL.priceDiv, get: (r) => r.row.priceDiv },
  priceEx: { label: LABEL.priceEx, get: (r) => r.row.priceEx },
  dropLevel: { label: LABEL.dropLevel, get: (r) => r.dropLevel },
  priorExpected: { label: LABEL.priorExpected, pct: true, get: (r) => r.prior?.expected },
  priorMedian: { label: LABEL.priorMedian, pct: true, get: (r) => r.prior?.median },
  priorAgree: { label: LABEL.priorAgree, get: (r) => r.prior?.agree },
  priorN: { label: LABEL.priorN, get: (r) => r.prior?.n },
};
export const FILTER_FIELD_KEYS = Object.keys(FILTER_FIELDS) as FilterField[];

/** One chip: `field op value`, value in the units the user typed (percent for pct fields). */
export interface FilterChip { field: FilterField; op: FilterOp; value: number }

const isField = (s: string): s is FilterField => Object.prototype.hasOwnProperty.call(FILTER_FIELDS, s);
const UNICODE_OPS: Record<string, FilterOp> = { '≤': '<=', '≥': '>=', '<': '<', '>': '>', '=': '=', '<=': '<=', '>=': '>=', '==': '=' };

/** "chg24h<=-20" or "chg24h ≤ -20%" -> chip; null when malformed or the field is unknown. */
export function parseChip(s: string): FilterChip | null {
  const m = /^\s*([A-Za-z][A-Za-z0-9]*)\s*(<=|>=|==|≤|≥|<|>|=)\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*%?\s*$/.exec(s);
  if (!m) return null;
  const [, field, op, raw] = m;
  const value = Number(raw);
  if (!isField(field) || !Number.isFinite(value)) return null;
  return { field, op: UNICODE_OPS[op], value };
}

/** Compact, URL-safe-ish form: "chg24h<=-20". Round-trips through parseChip. */
export function formatChip(c: FilterChip): string {
  return `${c.field}${c.op}${c.value}`;
}

/** Human label: "24h % ≤ -20%". */
export function chipLabel(c: FilterChip): string {
  const f = FILTER_FIELDS[c.field];
  return `${f.label.replace(/ %$/, '')} ${OP_LABEL[c.op]} ${c.value}${f.pct ? '%' : ''}`;
}

/** Comma-separated chips; malformed entries are dropped. */
export function parseChips(s: string | null | undefined): FilterChip[] {
  if (!s) return [];
  return s.split(',').map(parseChip).filter((c): c is FilterChip => c !== null);
}
export function formatChips(chips: readonly FilterChip[]): string {
  return chips.map(formatChip).join(',');
}

/** A row passes a chip only when the field has a value and the comparison holds. */
export function chipMatches(c: FilterChip, r: ScreenerRowDto): boolean {
  const f = FILTER_FIELDS[c.field];
  const v = f.get(r);
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  const t = f.pct ? c.value / 100 : c.value;
  switch (c.op) {
    case '<': return v < t;
    case '<=': return v <= t;
    case '>': return v > t;
    case '>=': return v >= t;
    case '=': return Math.abs(v - t) <= 1e-9 * Math.max(1, Math.abs(t));
  }
}

/** AND of all chips. */
export function applyFilters<T extends ScreenerRowDto>(rows: readonly T[], chips: readonly FilterChip[]): T[] {
  return chips.length === 0 ? [...rows] : rows.filter((r) => chips.every((c) => chipMatches(c, r)));
}

// ---- view state ------------------------------------------------------------------------

export type Dir = 'asc' | 'desc';

/** Everything a saved view captures. `cols: null` = the default column set. */
export interface ViewState {
  q: string;
  cat: string;
  minVol: number;
  filters: FilterChip[];
  sort: string;
  dir: Dir;
  cols: string[] | null;
  group: boolean;
}

export type QueryParams = Record<string, string | null>;

/** Query-string keys owned by the view (other params, e.g. `league`, are left alone). */
export const VIEW_PARAMS = ['q', 'cat', 'minVol', 'f', 'sort', 'cols', 'group'] as const;

/** View state -> query params; values equal to the defaults become null (removed from the URL). */
export function viewToQuery(v: ViewState, d: ViewState): QueryParams {
  const sortStr = (s: string, dir: Dir) => (dir === 'desc' ? '-' : '') + s;
  const cols = v.cols?.join(',') ?? null;
  const dcols = d.cols?.join(',') ?? null;
  return {
    q: v.q.trim() ? v.q : null,
    cat: v.cat || null,
    minVol: v.minVol !== d.minVol ? String(v.minVol) : null,
    f: v.filters.length ? formatChips(v.filters) : null,
    sort: sortStr(v.sort, v.dir) !== sortStr(d.sort, d.dir) ? sortStr(v.sort, v.dir) : null,
    cols: cols !== null && cols !== dcols ? cols : null,
    group: v.group !== d.group ? (v.group ? '1' : '0') : null,
  };
}

/** Query params -> the parts of a view state they specify. Unknown sort/column keys are dropped. */
export function viewFromQuery(p: QueryParams, sortKeys: readonly string[], colKeys: readonly string[]): Partial<ViewState> {
  const out: Partial<ViewState> = {};
  if (p['q']) out.q = p['q'];
  if (p['cat']) out.cat = p['cat'];
  if (p['minVol']) { const n = Number(p['minVol']); if (Number.isFinite(n) && n >= 0) out.minVol = n; }
  if (p['f']) out.filters = parseChips(p['f']);
  const s = p['sort'];
  if (s) {
    const desc = s.startsWith('-');
    const key = desc ? s.slice(1) : s;
    if (sortKeys.includes(key)) { out.sort = key; out.dir = desc ? 'desc' : 'asc'; }
  }
  if (p['cols']) {
    const cols = p['cols'].split(',').filter((c) => colKeys.includes(c));
    if (cols.length) out.cols = cols;
  }
  if (p['group'] === '1' || p['group'] === '0') out.group = p['group'] === '1';
  return out;
}

export interface SavedView { name: string; state: Partial<ViewState> }

/** Tolerant parse of stored views: anything malformed is skipped. */
export function parseSavedViews(json: string | null): SavedView[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is SavedView =>
      typeof x === 'object' && x !== null && typeof (x as SavedView).name === 'string' && typeof (x as SavedView).state === 'object' && (x as SavedView).state !== null)
      .map((x) => ({ name: x.name, state: { ...x.state, filters: (x.state.filters ?? []).filter((c) => c && isField(c.field) && FILTER_OPS.includes(c.op) && Number.isFinite(c.value)) } }));
  } catch {
    return [];
  }
}

/** Insert or replace by name (names are unique, case-sensitive), sorted by name. */
export function upsertView(views: readonly SavedView[], view: SavedView): SavedView[] {
  return [...views.filter((v) => v.name !== view.name), view].sort((a, b) => a.name.localeCompare(b.name));
}
