import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../api/api.service';
import type { LootEntryDto, PriceCheckDto, PriorDto } from '../api/types';
import { ClockService } from '../core/clock.service';
import { fmtAsOf, fmtPct, fmtPrice, isNum, priorTip, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { withBand } from '../shared/accuracy';
import { AccuracyBadgeComponent, AccuracyNoteComponent } from '../shared/accuracy-note.component';
import { ColDef, ColumnsComponent, ColumnsService } from '../shared/columns';
import { LoadStateComponent } from '../shared/load-state.component';
import { ViewService } from '../core/view.service';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { LANG, dict } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { IN_DIV, O, U, UNIT } from '../core/unit';

// ---- Pure display helpers (exported for tests) ----

/** "145 Div" when worth at least one Divine Orb, else "37.5 Ex"; in the Ex or Chaos view always in that unit. */
export function fmtValue(valueDiv: number, valueEx: number): string {
  if (!IN_DIV) return `${fmtPrice(valueDiv)} ${U}`;
  if (isNum(valueDiv) && valueDiv >= 1) return `${fmtPrice(valueDiv)} Div`;
  return `${fmtPrice(valueEx)} Ex`;
}

export const VERDICT_LABEL: Record<string, string> = dict<Record<string, string>>({
  en: { sell: 'sell to players', keep: 'keep (usually rises)', low: 'cheap: keep / bulk, never vendor', vendor: 'vendor for gold' },
  ru: { sell: 'продать игрокам', keep: 'оставить (обычно растёт)', low: 'дёшево: оставить / оптом, не торговцу', vendor: 'продать торговцу за золото' },
});
/** Short tag for a loot verdict code in the tables (English shows the code itself). */
const VERDICT_TAG: Record<string, string> = dict<Record<string, string>>({
  en: { sell: 'sell', keep: 'keep', low: 'low', vendor: 'vendor' },
  ru: { sell: 'продать', keep: 'оставить', low: 'дёшево', vendor: 'торговцу' },
});
export const verdictLabel = (v: string): string => VERDICT_LABEL[v] ?? v;

/** Entries matching the search, with the given verdicts, optionally excluding suspect prices, by value (highest first). */
export function pickEntries(
  entries: readonly LootEntryDto[], q: string, opts: { verdicts?: readonly string[]; suspect?: 'exclude' | 'only' | 'any' } = {},
): LootEntryDto[] {
  const terms = searchTerms(q);
  const suspect = opts.suspect ?? 'exclude';
  return entries
    .filter((e) => !opts.verdicts || opts.verdicts.includes(e.verdict))
    .filter((e) => (suspect === 'any' ? true : suspect === 'only' ? !!e.suspect : !e.suspect))
    .filter((e) => matchesAll(terms, e.name, e.baseType, e.group))
    .sort((a, b) => b.valueDiv - a.valueDiv);
}

/** What to do with a looted exchange item, from its Decide verdict (the loot verdict when Decide has no row):
 * convert it now, hold it and convert later, sell it whenever, or none of these (cheap, no call: the "other" list). */
export type CurrencyGroup = 'now' | 'later' | 'whenever' | null;
export function currencyGroup(e: LootEntryDto): CurrencyGroup {
  switch (e.decision) {
    case 'SellNow': return 'now';
    case 'SellLater': case 'Buy': return 'later';
    case 'Sell': return 'whenever';
    case null: case undefined: return e.verdict === 'keep' ? 'later' : e.verdict === 'sell' ? 'whenever' : null;
    default: return null;
  }
}

/** Exchange items in one group matching the search: "convert now" biggest fall first is the API's order, so by value here. */
export function pickCurrency(entries: readonly LootEntryDto[], q: string, group: Exclude<CurrencyGroup, null>): LootEntryDto[] {
  const terms = searchTerms(q);
  return entries
    .filter((e) => currencyGroup(e) === group)
    .filter((e) => matchesAll(terms, e.name, e.baseType, e.group))
    .sort((a, b) => b.valueDiv - a.valueDiv);
}

/** Rows hidden from the main lists: suspect prices (any verdict), vendor trash, and exchange items with no call. */
export function otherEntries(entries: readonly LootEntryDto[], q: string): LootEntryDto[] {
  const terms = searchTerms(q);
  return entries
    .filter((e) => !!e.suspect || (e.kind === 'currency' ? currencyGroup(e) === null : e.verdict === 'vendor' || e.verdict === 'low'))
    .filter((e) => matchesAll(terms, e.name, e.baseType, e.group))
    .sort((a, b) => b.valueDiv - a.valueDiv);
}

const TOP = 30;

/** Columns of the loot tables (item and icon always show). */
export const LOOT_COLS: readonly ColDef[] = dict<readonly ColDef[]>({
  en: [
    { key: 'value', label: 'Value' },
    { key: 'listed', label: 'Listed (uniques)', noise: true, tip: 'poe.ninja listings' },
    { key: 'lvl', label: 'Lvl (uniques)', noise: true, tip: 'Level required' },
    { key: 'group', label: 'Group (exchange items)' },
    { key: 'past', label: 'Past leagues (Expected)', tip: 'The shared Expected over the span; raw median in the tooltip' },
    { key: 'note', label: 'Note' },
  ],
  ru: [
    { key: 'value', label: 'Стоимость' },
    { key: 'listed', label: 'Выставлено (уникальные)', noise: true, tip: 'Предложения на poe.ninja' },
    { key: 'lvl', label: 'Ур. (уникальные)', noise: true, tip: 'Требуемый уровень' },
    { key: 'group', label: 'Группа (предметы биржи)' },
    { key: 'past', label: 'Прошлые лиги (Ожидаемое)', tip: 'Общее Ожидаемое за период; сырая медиана во всплывающей подсказке' },
    { key: 'note', label: 'Заметка' },
  ],
});

const T = dict({
  en: {
    title: 'Loot: sell, keep or vendor?',
    charLevel: 'Character level',
    any: 'any',
    saveLevel: 'save as my level',
    adviceOnly: 'advice only — you place every trade',
    priceLeague: 'price league',
    uniquesAsOf: (t: string) => `uniques ${t}`,
    sellBar: 'sell bar',
    sharedRuleTip: 'One sell bar for the whole site: change it under Rules in the context bar or in Settings',
    sharedRule: ' (shared rule)',
    levelLine: (area: number, hidden: number) =>
      'only what can drop up to area level ' + area + ' (your level + 10)' + (hidden ? '; ' + hidden + ' exchange items that drop only in the endgame or higher up are hidden' : ''),
    noLevel: 'no level set: everything shown, endgame drops included',
    prices: 'Prices:',
    pcTitle: 'Price check',
    pcPlaceholder: 'Hover an item in game, press Ctrl+C, and paste it here (Ctrl+V). The text starts with "Item Class:".',
    checkPrice: 'Check price',
    pcHint: 'Ctrl+Enter also checks; pasting checks automatically.',
    checking: 'checking…',
    requiresLevel: (n: number) => ` · requires level ${n}`,
    listings: 'listings',
    priceHistory: 'price history →',
    charts: 'charts →',
    verdictOnDecide: 'verdict on Decide →',
    suspectData: 'suspect data',
    otherVariants: 'Other variants',
    noPrices: 'No prices yet.',
    search: 'Search', searchPh: 'name, base type or group',
    filtersEvery: 'filters every list on this page',
    uniquesSell: 'Uniques worth selling',
    listIn: 'list them in your ',
    merchantTab: 'Merchant tab',
    more: (n: number) => `+${n} more — narrow with search`,
    currencyTitle: 'Currency & exchange items',
    tradeOnCx: 'trade on the Currency Exchange',
    nowTitle: 'Convert now: usually falls',
    nowNote: 'Past leagues: it lost value against {Us} by the end of your span. Sell it on the exchange (cheap ones in bulk) and hold {Us}, or what Where to hold ranks first.',
    laterTitle: 'Hold, convert later: usually rises',
    laterNote: 'Past leagues: it gained against {Us}. Keep what you loot and convert it around the phase shown.',
    wheneverTitle: 'Sell whenever: no edge either way',
    wheneverNote: 'Worth a trade, but past leagues do not agree on a direction: sell when convenient.',
    sellAt: (p: string) => `convert around ${p}`,
    showOthers: (n: number) => `Show suspect prices, cheap currency with no call, and vendor items (${n})`,
    othersNote: 'Suspect rows have too few listings to trust the price: check the trade site before you sell. "Vendor" items are worth less than the sell threshold; cheap currency with no clear rise or fall is still worth keeping for crafting or selling in bulk.',
    filterTitle: 'Loot filter',
    baseCustom: (n: string) => `base: ${n} (custom)`,
    baseNeverSink: 'base: NeverSink',
    notDownloaded: '(not downloaded yet)',
    auto: (l: string) => `auto: ${l}`,
    highlightFrom: 'highlight from',
    tiersTitle: 'Highlight tiers',
    tiersNote: 'Lower bound of each tier in {Us}; empty = your level\'s default. See what lands in each tier before downloading (like Scalpel\'s economy audit). Saved in this browser.',
    tierName: { T1: 'T1 red, beam', T2: 'T2 orange, beam', T3: 'T3 yellow, short beam', T4: 'T4 quiet label' } as Record<string, string>,
    fromSell: 'from your sell bar', items: (n: number) => `${n} item${n === 1 ? '' : 's'}`, resetTiers: 'Reset to level defaults',
    download: 'Download filter',
    install: 'Install to game folder',
    filterP1: 'The generated file puts value highlights in front of NeverSink\'s filter, the most used PoE2 filter, downloaded daily from its GitHub releases. Auto strictness follows your character level: regular in the campaign, semi-strict from 65, strict from 80. A custom ',
    filterP2: (d: (div: number) => string) => ` on the host replaces NeverSink's. Filters are first-match, so our blocks only add highlights and never hide anything. Beams, sounds and minimap icons start at ${d(0.1)} in the campaign (or with no level set), ${d(0.2)} from level 65 and ${d(0.5)} from 80; the cheapest tier above your threshold gets a coloured label only, so the sounds keep meaning something. Set your level and regenerate as you progress. Corrupted unique prices are left out (drops are not corrupted). Put the file in `,
    filterP3: ' and select it in Options → Game. Prices move: regenerate it daily.',
    item: 'Item', value: 'Value', listingsTip: 'poe.ninja listings', listed: 'Listed', levelTip: 'Level required', lvl: 'Lvl', group: 'Group',
    pastLeagues: 'Past leagues', note: 'Note',
    drops: (s: string) => 'drops: ' + s,
    nothing: 'nothing matches',
    pastHead: 'Expected: the shared headline over the span (median change in past leagues, adjusted for how many agree, after costs), from poe2scout asking prices for uniques (supplementary). Hover a cell for the raw median, range and n.',
    cellHead: (pct: string, conf: string) => `Expected ${pct} (${conf} confidence)`,
    hiddenInFocus: (n: number | undefined) => ` — hidden in Focus: fewer than ${n} leagues`,
    conf: { high: 'high', medium: 'medium', low: 'low' } as Record<string, string>,
    levelCleared: 'level cleared',
    savedLevel: (n: number | null) => `saved level ${n}`,
    writtenTo: (p: string) => `written to ${p}`,
  },
  ru: {
    title: 'Добыча: продать, оставить или торговцу?',
    charLevel: 'Уровень персонажа',
    any: 'любой',
    saveLevel: 'сохранить как мой уровень',
    adviceOnly: 'только советы — каждую сделку вы совершаете сами',
    priceLeague: 'лига цен',
    uniquesAsOf: (t) => `уникальные: ${t}`,
    sellBar: 'порог продажи',
    sharedRuleTip: 'Один порог продажи для всего сайта: меняется в «Правилах» панели контекста или в «Настройках»',
    sharedRule: ' (общее правило)',
    levelLine: (area, hidden) =>
      'только то, что может выпасть до уровня области ' + area + ' (ваш уровень + 10)' + (hidden ? '; скрыто предметов биржи, которые падают только в эндгейме или выше: ' + hidden : ''),
    noLevel: 'уровень не задан: показано всё, включая дроп эндгейма',
    prices: 'Цены:',
    pcTitle: 'Проверка цены',
    pcPlaceholder: 'Наведите курсор на предмет в игре, нажмите Ctrl+C и вставьте сюда (Ctrl+V). Текст начинается с «Item Class:» (или «Класс предмета:»).',
    checkPrice: 'Проверить цену',
    pcHint: 'Ctrl+Enter тоже проверяет; при вставке проверка запускается сама.',
    checking: 'проверка…',
    requiresLevel: (n) => ` · требуется уровень ${n}`,
    listings: 'предложений',
    priceHistory: 'история цен →',
    charts: 'графики →',
    verdictOnDecide: 'вердикт в «Решить» →',
    suspectData: 'подозрительные данные',
    otherVariants: 'Другие варианты',
    noPrices: 'Цен пока нет.',
    search: 'Поиск', searchPh: 'название, база или группа',
    filtersEvery: 'фильтрует все списки на странице',
    uniquesSell: 'Уникальные предметы на продажу',
    listIn: 'выставьте их во ',
    merchantTab: 'вкладку торговца (Merchant tab)',
    more: (n) => `ещё +${n} — уточните поиском`,
    currencyTitle: 'Валюта и предметы биржи',
    tradeOnCx: 'торгуйте на бирже валют',
    nowTitle: 'Обменять сейчас: обычно дешевеет',
    nowNote: 'Прошлые лиги: к концу вашего периода дешевел относительно {U1}. Продайте на бирже (дешёвое — оптом) и держите {U1} или то, что первым стоит в «Где хранить».',
    laterTitle: 'Держать, обменять позже: обычно дорожает',
    laterNote: 'Прошлые лиги: дорожал относительно {U1}. Оставляйте добытое и обменяйте около указанной фазы.',
    wheneverTitle: 'Продать когда угодно: без явного преимущества',
    wheneverNote: 'Стоит сделки, но прошлые лиги не согласны в направлении: продайте, когда удобно.',
    sellAt: (p) => `обменять около ${p}`,
    showOthers: (n) => `Показать подозрительные цены, дешёвую валюту без сигнала и предметы для торговца (${n})`,
    othersNote: 'У подозрительных строк слишком мало предложений, чтобы доверять цене: перед продажей проверьте сайт торговли. Предметы «торговцу» стоят меньше порога продажи; дешёвую валюту без явного роста или падения всё равно стоит оставить для крафта или продажи оптом.',
    filterTitle: 'Фильтр добычи',
    baseCustom: (n) => `основа: ${n} (свой)`,
    baseNeverSink: 'основа: NeverSink',
    notDownloaded: '(ещё не загружен)',
    auto: (l) => `авто: ${l}`,
    highlightFrom: 'подсвечивать от',
    tiersTitle: 'Уровни подсветки',
    tiersNote: 'Нижняя граница каждого уровня в {U1}; пусто = значение по умолчанию для вашего уровня персонажа. Посмотрите, что попадает в каждый уровень, прежде чем скачивать (как экономический аудит в Scalpel). Сохраняется в этом браузере.',
    tierName: { T1: 'T1 красный, луч', T2: 'T2 оранжевый, луч', T3: 'T3 жёлтый, короткий луч', T4: 'T4 тихая подпись' } as Record<string, string>,
    fromSell: 'от вашего порога продажи', items: (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'предмет' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'предмета' : 'предметов'}`, resetTiers: 'Сбросить к значениям уровня',
    download: 'Скачать фильтр',
    install: 'Установить в папку игры',
    filterP1: 'Созданный файл ставит подсветку ценного перед фильтром NeverSink — самым популярным фильтром PoE2, который ежедневно загружается из его релизов на GitHub. Автоматическая строгость следует уровню персонажа: regular в кампании, semi-strict с 65, strict с 80. Свой файл ',
    filterP2: (d) => ` на сервере заменяет фильтр NeverSink. Фильтры срабатывают по первому совпадению, поэтому наши блоки только добавляют подсветку и ничего не скрывают. Лучи, звуки и значки на миникарте начинаются с ${d(0.1)} в кампании (или без заданного уровня), ${d(0.2)} с 65 уровня и ${d(0.5)} с 80; самый дешёвый уровень выше порога получает только цветную подпись, чтобы звуки не теряли смысл. Укажите уровень и пересоздавайте фильтр по мере прохождения. Цены осквернённых уникальных предметов не учитываются (дроп не бывает осквернённым). Положите файл в `,
    filterP3: ' и выберите его в Options → Game. Цены меняются: пересоздавайте фильтр ежедневно.',
    item: 'Предмет', value: 'Стоимость', listingsTip: 'Предложения на poe.ninja', listed: 'Выставлено', levelTip: 'Требуемый уровень', lvl: 'Ур.', group: 'Группа',
    pastLeagues: 'Прошлые лиги', note: 'Заметка',
    drops: (s) => 'дроп: ' + s,
    nothing: 'ничего не найдено',
    pastHead: 'Ожидаемое: общее главное число за период (медианное изменение в прошлых лигах с поправкой на число согласных лиг, после издержек); для уникальных — по запрашиваемым ценам poe2scout (дополнительно). Наведите на ячейку, чтобы увидеть сырую медиану, диапазон и n.',
    cellHead: (pct, conf) => `Ожидаемое ${pct} (уверенность: ${conf})`,
    hiddenInFocus: (n) => ` — скрыто в режиме «Фокус»: меньше ${n} лиг`,
    conf: { high: 'высокая', medium: 'средняя', low: 'низкая' },
    levelCleared: 'уровень сброшен',
    savedLevel: (n) => `уровень ${n} сохранён`,
    writtenTo: (p) => `записан в ${p}`,
  },
});

@Component({
  selector: 'app-loot-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, NgTemplateOutlet, RouterLink, AccuracyBadgeComponent, AccuracyNoteComponent, ColumnsComponent, LoadStateComponent, PoedbLinkComponent, PageHelpComponent,
    TermDirective, ...FORMAT_PIPES],
  styles: `
    .hdr { display: flex; flex-wrap: wrap; gap: 6px 22px; align-items: baseline; }
    .pc textarea { width: 100%; min-height: 90px; resize: vertical; background: var(--panel-2); color: var(--text);
      border: 1px solid var(--border); border-radius: 4px; padding: 6px 8px; font: .75rem var(--mono); }
    .pc .actions { display: flex; gap: 10px; align-items: center; margin-top: 6px; }
    .pc-msg { font-size: 1rem; font-weight: 600; margin: 10px 0 6px; color: var(--heading); }
    .pc-msg.v-sell { color: var(--up); } .pc-msg.v-keep { color: var(--ex); } .pc-msg.v-vendor { color: var(--muted); }
    .pc-entry { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .pc-entry .big { font: 600 1.25rem var(--mono); color: var(--accent); }
    .pc-entry .links { display: flex; gap: 12px; font-size: .75rem; }
    .icon { width: 24px; height: 24px; object-fit: contain; vertical-align: middle; }
    .icon.lg { width: 48px; height: 48px; }
    .base { color: var(--muted); font-size: .6875rem; }
    .chip { font: .625rem var(--mono); padding: 1px 6px; border-radius: 8px; background: var(--panel-2); border: 1px solid var(--border); color: var(--muted); white-space: nowrap; }
    .v { font: .6875rem var(--mono); padding: 1px 6px; border-radius: 3px; border: 1px solid var(--border); white-space: nowrap; }
    .v.sell { color: var(--up); border-color: var(--up-border); } .v.keep { color: var(--ex); border-color: var(--ex-border); }
    .v.low { color: var(--warn); border-color: var(--warn-border); } .v.vendor { color: var(--muted); }
    .basis-line { font-size: .75rem; margin: -4px 0 8px; }
    .src { font-size: .6875rem; margin-left: 6px; }
    td.note-cell { max-width: 260px; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
    tr.suspect td, .suspect-box { opacity: .65;
      background-image: repeating-linear-gradient(45deg, transparent 0 6px, var(--hatch) 6px 12px); }
    td .n { font-size: .625rem; margin-left: 3px; }
    .more { font-size: .6875rem; color: var(--muted); padding: 4px 6px; }
    details > summary { cursor: pointer; color: var(--muted); }
    .ok { color: var(--up); } .err { color: var(--down); }
    table.tiers input { width: 5.5em; }
    .filter-actions { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
    a.btn { background: var(--panel-2); border: 1px solid var(--border); border-radius: 4px; padding: 3px 9px; color: var(--accent); }
    .table-wrap.short { max-height: 520px; }
    .group-note { font-size: .75rem; margin: 0 0 6px; }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <label class="muted" data-help="loot.level" appTerm="areaLevel">{{ t.charLevel }}
        <input type="number" min="1" max="100" step="1" [value]="level() ?? ''" (change)="setLevel($event)" [placeholder]="t.any" />
      </label>
      <button (click)="saveLevel()" [disabled]="saving()">{{ t.saveLevel }}</button>
      @if (saveMsg(); as m) { <span [class]="m.ok ? 'ok' : 'err'">{{ m.text }}</span> }
      <span class="label-tag">{{ t.adviceOnly }}</span>
    </div>
    <app-page-help key="loot" />

    @if (dto(); as d) {
      <div class="hdr panel" data-help="loot.header">
        <span><span class="muted" appTerm="priceLeague">{{ t.priceLeague }}</span> <strong>{{ d.priceLeague }}</strong></span>
        <span class="data-age">{{ t.uniquesAsOf(asOfText()) }}</span>
        <span><span class="muted" appTerm="divEx">Div:Ex</span> <span class="mono">1 Div = {{ d.exPerDiv | price }} Ex</span></span>
        <span><span class="muted" appTerm="sellBar">{{ t.sellBar }}</span> <span class="mono">{{ d.lootMinEx | price }} Ex</span>
          <span class="muted" [title]="t.sharedRuleTip">{{ t.sharedRule }}</span></span>
        <app-accuracy-note [acc]="d.accuracy" calls="all" />
        <span class="muted">{{ d.characterLevel ? t.levelLine(d.characterLevel + 10, d.currencyHidden) : t.noLevel }}</span>
      </div>
      @if (d.priceBasis) { <div class="muted basis-line">{{ t.prices }} {{ d.priceBasis }}</div> }
    }

    <section class="panel pc" data-help="loot.pc">
      <h2>{{ t.pcTitle }}</h2>
      <textarea [value]="pcText()" (input)="pcText.set(val($event))" (paste)="onPaste()" (keydown.control.enter)="check()"
        [placeholder]="t.pcPlaceholder"></textarea>
      <div class="actions">
        <button (click)="check()" [disabled]="checking() || !pcText().trim()">{{ t.checkPrice }}</button>
        <span class="muted">{{ t.pcHint }}</span>
        @if (checking()) { <span class="muted">{{ t.checking }}</span> }
      </div>
      @if (pcError(); as e) { <div class="state error">{{ e }}</div> }
      @if (pc(); as r) {
        <div class="pc-msg" [class]="'pc-msg v-' + (r.entry?.verdict ?? '')">{{ r.message }}</div>
        @if (r.entry; as e) {
          <div class="pc-entry" [class.suspect-box]="!!e.suspect">
            @if (e.icon) { <app-poedb-link [name]="e.name"><img class="icon lg" [src]="e.icon" alt="" /></app-poedb-link> }
            <div>
              <div><strong>{{ e.name }}</strong><app-poedb-link [name]="e.name" /> @if (e.baseType) { <span class="base">{{ e.baseType }}</span> }</div>
              <div class="muted">{{ e.group }}@if (e.levelRequired) { {{ t.requiresLevel(e.levelRequired) }} }@if (e.listings !== null) { · {{ e.listings | int }} {{ t.listings }} }</div>
              <div class="links">
                @if (e.kind === 'unique') { <a routerLink="/uniques" [queryParams]="e.key ? { u: e.key } : { q: e.name }">{{ t.priceHistory }}</a> }
                @if (e.itemId) { <a [routerLink]="['/item', e.itemId]">{{ t.charts }}</a> }
                <a routerLink="/decide" [queryParams]="{ q: e.name }">{{ t.verdictOnDecide }}</a>
              </div>
            </div>
            <span class="big">{{ value(e) }}</span>
            <span class="muted mono" [appPrice]="e.valueDiv">{{ e.valueDiv | price }} {{ u }} · {{ e.valueEx | price }} {{ o }}</span>
            <span class="v" [class]="'v ' + e.verdict" appTerm="lootVerdict">{{ verdictLabel(e.verdict) }}</span>
            @if (e.suspect) { <span class="badge warn" [title]="e.suspect" appTerm="suspect">{{ t.suspectData }}</span> }
            <span class="muted">{{ e.note }}</span>
          </div>
        }
        @if (r.alternatives.length) {
          <h3 style="margin-top: 10px">{{ t.otherVariants }}</h3>
          <ng-container *ngTemplateOutlet="entryTable; context: { $implicit: r.alternatives, unique: true }" />
        }
      }
    </section>

    <app-load-state [res]="loot" [empty]="!dto()" [emptyText]="t.noPrices"><ng-template>
      <div class="controls" data-help="loot.search">
        <label>{{ t.search }} <input type="search" [value]="q()" (input)="q.set(val($event))" [placeholder]="t.searchPh" /></label>
        <span class="muted">{{ t.filtersEvery }}</span>
        <app-columns table="loot" [defs]="cols" />
      </div>
      <div class="cols-2">
        <section class="panel" data-help="loot.uniques">
          <div class="panel-head"><h2 class="up">{{ t.uniquesSell }}</h2><span class="muted">{{ t.listIn }}<span appTerm="merchantTab">{{ t.merchantTab }}</span></span></div>
          <div class="table-wrap short">
            <ng-container *ngTemplateOutlet="entryTable; context: { $implicit: uniquesSell().slice(0, top), unique: true }" />
          </div>
          @if (uniquesSell().length > top) { <div class="more">{{ t.more(uniquesSell().length - top) }}</div> }
        </section>
        <section class="panel" data-help="loot.currency">
          <div class="panel-head"><h2>{{ t.currencyTitle }}</h2><span class="muted">{{ t.tradeOnCx }}</span></div>
          @for (g of groups; track g.key) {
            <h3 [style.color]="g.color" [style.margin-top.px]="$first ? 0 : 12">{{ g.title }}</h3>
            <p class="muted group-note">{{ g.note }}</p>
            <div class="table-wrap short">
              <ng-container *ngTemplateOutlet="entryTable; context: { $implicit: currency()[g.key].slice(0, top), unique: false }" />
            </div>
            @if (currency()[g.key].length > top) { <div class="more">{{ t.more(currency()[g.key].length - top) }}</div> }
          }
        </section>
      </div>

      <section class="panel" data-help="loot.others">
        <details (toggle)="othersOpen.set(isOpen($event))">
          <summary>{{ t.showOthers(others().length) }}</summary>
          @if (othersOpen()) {
            <p class="muted" style="margin-top: 8px">{{ t.othersNote }}</p>
            <div class="table-wrap">
              <ng-container *ngTemplateOutlet="entryTable; context: { $implicit: others(), unique: true }" />
            </div>
          }
        </details>
      </section>
    </ng-template></app-load-state>

    <section class="panel" data-help="loot.filter">
      <h2>{{ t.filterTitle }}</h2>
      <div class="filter-actions">
        @if (filterInfo.value(); as fi) {
          @if (fi.custom) {
            <span class="muted">{{ t.baseCustom(fi.customName ?? '') }}</span>
          } @else {
            <label class="muted"><span appTerm="neverSink">{{ t.baseNeverSink }}</span> {{ fi.version ?? t.notDownloaded }}
              <select [value]="strictness() ?? ''" appTerm="strictness" (change)="setStrictness($event)">
                <option value="">{{ t.auto(levelName(fi.autoStrictness)) }}</option>
                @for (l of fi.levels; track l.level) {
                  <option [value]="l.level" [disabled]="!l.available">{{ l.level }} {{ l.name.toLowerCase() }}</option>
                }
              </select>
            </label>
          }
        }
        <label class="muted" appTerm="highlightFrom">{{ t.highlightFrom }} <input type="number" min="0" step="1" [value]="minEx() ?? ''" (change)="setMinEx($event)" /> Ex</label>
        <a class="btn" [href]="filterUrl()" download="exile-ledger.filter">{{ t.download }}</a>
        <button (click)="install()" [disabled]="installing()">{{ t.install }}</button>
        @if (installMsg(); as m) { <span [class]="m.ok ? 'ok' : 'err'">{{ m.text }}</span> }
      </div>
      <h3>{{ t.tiersTitle }}</h3>
      <p class="muted">{{ t.tiersNote }}</p>
      @if (preview.value(); as pv) {
        <table class="grid tiers">
          <tbody>
            @for (tr of pv.tiers; track tr.name; let i = $index) {
              <tr>
                <td>{{ t.tierName[tr.name] ?? tr.name }}</td>
                <td class="num">
                  @if (i < 3) {
                    ≥ <input type="number" min="0" [attr.step]="inEx ? 1 : 0.05" [placeholder]="pv.defaults[i]" [value]="tierBounds()[i] ?? ''" (change)="setTier(i, $event)" /> {{ u }}
                  } @else { <span class="muted">{{ t.fromSell }}</span> }
                </td>
                <td class="num">{{ t.items(tr.count) }}</td>
                <td class="muted">{{ tr.top.join(', ') }}</td>
              </tr>
            }
          </tbody>
        </table>
        <button type="button" (click)="resetTiers()">{{ t.resetTiers }}</button>
      }
      <p class="muted">
        {{ t.filterP1 }}<span class="mono">data/filters/base.filter</span>{{ t.filterP2(tier) }}<span class="mono">Documents/My Games/Path of Exile 2</span>{{ t.filterP3 }}
      </p>
    </section>

    <ng-template #entryTable let-rows let-unique="unique">
      <table class="grid">
        <thead><tr>
          <th></th><th>{{ t.item }}</th>@if (vis().has('value')) { <th class="num">{{ t.value }}</th> }
          @if (unique) {
            @if (vis().has('listed')) { <th class="num" [title]="t.listingsTip" appTerm="listings">{{ t.listed }}</th> }
            @if (vis().has('lvl')) { <th class="num" [title]="t.levelTip" appTerm="levelReq">{{ t.lvl }}</th> }
          }
          @else if (vis().has('group')) { <th>{{ t.group }}</th> }
          @if (anyPast() && vis().has('past')) { <th class="num" [title]="unique ? pastTip() : pastHead" appTerm="expected">{{ t.pastLeagues }}@if (unique) {<app-accuracy-badge [acc]="dto()?.accuracy" />}</th> }
          @if (vis().has('note')) { <th>{{ t.note }}</th> }
        </tr></thead>
        <tbody>
          @for (e of rows; track $index) {
            <tr [class.suspect]="!!e.suspect">
              <td>@if (e.icon) { <app-poedb-link [name]="e.name"><img class="icon" [src]="e.icon" alt="" loading="lazy" /></app-poedb-link> }</td>
              <td class="name" [title]="e.name + (e.baseType ? ' — ' + e.baseType : '')">
                <app-poedb-link class="end" [name]="e.name" />{{ e.name }} @if (e.baseType) { <span class="base">{{ e.baseType }}</span> }
                @if (unique) { <span class="chip">{{ e.group }}</span> }
                @if (e.suspect) { <span class="badge warn" [title]="e.suspect" appTerm="suspect">{{ t.suspectData }}</span> }
                @if (e.verdict !== 'sell') { <span [class]="'v ' + e.verdict" appTerm="lootVerdict">{{ verdictTag(e.verdict) }}</span> }
              </td>
              @if (vis().has('value')) { <td class="num" [title]="(e.valueDiv | price) + ' ' + u + ' · ' + (e.valueEx | price) + ' ' + o">{{ value(e) }}</td> }
              @if (unique) {
                @if (vis().has('listed')) { <td class="num">{{ e.listings | int }}</td> }
                @if (vis().has('lvl')) { <td class="num">{{ e.levelRequired ?? '—' }}</td> }
              }
              @else if (vis().has('group')) { <td><span class="chip">{{ e.group }}</span>@if (e.source) { <span class="muted src" [title]="t.drops(e.source)" appTerm="dropSource">{{ e.source }}</span> }</td> }
              @if (anyPast() && vis().has('past')) {
                <td class="num" [title]="pastCellTip(e.past, unique)">
                  @if (shownPast(e.past); as p) {<span [class]="sign(p.expected)">{{ p.expected | pct: 0 }}</span><span class="n muted">n{{ p.n }}</span>} @else {<span class="muted">—</span>}</td>
              }
              @if (vis().has('note')) {
                <td class="note-cell" [title]="e.advice ?? e.note">@if (e.sellAt) { <span class="chip">{{ t.sellAt(e.sellAt) }}</span> }{{ e.advice ?? e.note }}</td>
              }
            </tr>
          } @empty {
            <tr><td colspan="7" class="muted">{{ t.nothing }}</td></tr>
          }
        </tbody>
      </table>
    </ng-template>
  `,
})
export class LootPage {
  private readonly api = inject(ApiService);
  private readonly clock = inject(ClockService);
  protected readonly top = TOP;
  protected readonly verdictLabel = verdictLabel;
  protected readonly priorTip = priorTip;
  protected readonly withBand = withBand;
  protected readonly pastHead = T.pastHead;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;
  protected readonly inEx = !IN_DIV;
  protected verdictTag(v: string): string { return VERDICT_TAG[v] ?? v; }
  private readonly view = inject(ViewService);
  /** A filter tier, set in Divines: in the Exalt view, about how many Exalted that is today. */
  protected readonly tier = (div: number): string =>
    !IN_DIV && this.view.perDiv() !== 1 ? `≈${fmtPrice(div * this.view.perDiv())} ${U}` : `${div} Div`;
  protected readonly cols = LOOT_COLS;
  protected readonly vis = inject(ColumnsService).visible('loot', LOOT_COLS);
  /** Focus mode shows a past-league number only when it has the leagues the rules need. */
  protected shownPast(p: PriorDto | null | undefined): PriorDto | null {
    if (!p) return null;
    const min = this.view.rules()?.minLeagues ?? 0;
    return this.view.focus() && p.n < min ? null : p;
  }
  protected pastCellTip(p: PriorDto | null | undefined, unique: boolean): string {
    if (!p) return priorTip(p);
    const head = T.cellHead(fmtPct(p.expected, 0), T.conf[p.confidence] ?? p.confidence) + (this.shownPast(p) ? '' : T.hiddenInFocus(this.view.rules()?.minLeagues));
    const t = head + '\n' + priorTip(p);
    return unique ? withBand(t, this.dto()?.accuracy) : t;
  }
  protected readonly pastTip = computed(() => withBand(this.pastHead, this.dto()?.accuracy));
  protected readonly sign = signClass;

  protected readonly profile = resource({ loader: ({ abortSignal }) => this.api.profile(abortSignal) });
  /** The level used for the loot query: the profile's until the user types another. */
  protected readonly level = linkedSignal<number | null>(() => (this.profile.hasValue() ? this.profile.value().characterLevel : null));

  protected readonly loot = resource({
    // Wait for the profile (or its failure) so the first request already uses the saved level.
    params: () => (this.profile.hasValue() || this.profile.error() ? { level: this.level(), view: this.view.key() } : undefined),
    loader: ({ params, abortSignal }) => this.api.loot(params.level, abortSignal),
  });
  protected readonly dto = computed(() => (this.loot.hasValue() ? this.loot.value() : null));
  protected readonly asOfText = computed(() => fmtAsOf(this.dto()?.uniquesAsOf, this.clock.now()));

  protected readonly q = signal('');
  protected readonly uniquesSell = computed(() => pickEntries(this.dto()?.uniques ?? [], this.q(), { verdicts: ['sell'] }));
  protected readonly groups = [
    { key: 'now', title: T.nowTitle, note: T.nowNote, color: 'var(--down)' },
    { key: 'later', title: T.laterTitle, note: T.laterNote, color: 'var(--ex)' },
    { key: 'whenever', title: T.wheneverTitle, note: T.wheneverNote, color: 'var(--up)' },
  ] as const;
  protected readonly currency = computed(() => {
    const all = this.dto()?.currency ?? [];
    const q = this.q();
    return { now: pickCurrency(all, q, 'now'), later: pickCurrency(all, q, 'later'), whenever: pickCurrency(all, q, 'whenever') };
  });
  protected readonly others = computed(() => otherEntries([...(this.dto()?.uniques ?? []), ...(this.dto()?.currency ?? [])], this.q()));
  protected readonly othersOpen = signal(false);
  /** The past-leagues column only appears once some entry has poe2scout history. */
  protected readonly anyPast = computed(() => [...(this.dto()?.uniques ?? []), ...(this.dto()?.currency ?? [])].some((e) => !!e.past));

  // ---- save level ----
  protected readonly saving = signal(false);
  protected readonly saveMsg = signal<{ ok: boolean; text: string } | null>(null);

  protected setLevel(e: Event): void {
    const raw = this.val(e).trim();
    const n = Math.round(Number(raw));
    this.level.set(raw === '' || !Number.isFinite(n) || n <= 0 ? null : Math.min(100, n));
    this.saveMsg.set(null);
  }

  protected async saveLevel(): Promise<void> {
    this.saving.set(true);
    this.saveMsg.set(null);
    try {
      const p = await this.api.profile();
      await this.api.saveProfile({ ...p, characterLevel: this.level() });
      this.saveMsg.set({ ok: true, text: this.level() === null ? T.levelCleared : T.savedLevel(this.level()) });
    } catch (e) {
      this.saveMsg.set({ ok: false, text: errText(e) });
    } finally {
      this.saving.set(false);
    }
  }

  // ---- price check ----
  protected readonly pcText = signal('');
  protected readonly pc = signal<PriceCheckDto | null>(null);
  protected readonly pcError = signal<string | null>(null);
  protected readonly checking = signal(false);

  protected onPaste(): void {
    // The textarea's value updates after the paste event; check on the next tick.
    setTimeout(() => void this.check(), 0);
  }

  protected async check(): Promise<void> {
    const text = this.pcText().trim();
    if (!text) return;
    this.checking.set(true);
    this.pcError.set(null);
    try {
      this.pc.set(await this.api.priceCheck(text));
    } catch (e) {
      this.pc.set(null);
      this.pcError.set(errText(e));
    } finally {
      this.checking.set(false);
    }
  }

  // ---- loot filter ----
  protected readonly minEx = linkedSignal<number | null>(() => this.dto()?.lootMinEx ?? null);
  protected readonly filterInfo = resource({ loader: ({ abortSignal }) => this.api.lootFilterInfo(abortSignal) });
  /** Null means auto (from the character level). */
  protected readonly strictness = signal<number | null>(null);
  /** A plain download link (no X-Lang header): the language goes in the query so the file's comments match the site. */
  /** Hand-set lower bounds for T1, T2, T3 in the site's unit (null = the level's default), kept in this browser. */
  protected readonly tierBounds = signal<(number | null)[]>(loadTiers());
  private readonly tiers = computed(() => { const b = this.tierBounds(); return { t1: b[0] ?? null, t2: b[1] ?? null, t3: b[2] ?? null }; });
  protected readonly preview = resource({
    params: () => ({ minEx: this.minEx(), tiers: this.tiers(), view: this.view.key() }),
    loader: ({ params, abortSignal }) => this.api.lootFilterPreview(params.minEx, params.tiers, abortSignal),
  });
  protected setTier(i: number, e: Event): void {
    const raw = this.val(e).trim();
    const n = Number(raw);
    const next = [...this.tierBounds()];
    next[i] = raw === '' || !Number.isFinite(n) || n <= 0 ? null : n;
    this.tierBounds.set(next);
    saveTiers(next);
  }
  protected resetTiers(): void { this.tierBounds.set([null, null, null]); saveTiers([null, null, null]); }
  protected readonly filterUrl = computed(() => {
    const u = this.api.lootFilterUrl(this.minEx(), this.strictness(), this.tiers());
    return `${u}${u.includes('?') ? '&' : '?'}lang=${LANG}&unit=${UNIT}`;
  });
  protected setStrictness(e: Event): void {
    const v = (e.target as HTMLSelectElement).value;
    this.strictness.set(v === '' ? null : Number(v));
  }
  protected levelName(level: number): string {
    return this.filterInfo.value()?.levels.find((l) => l.level === level)?.name.toLowerCase() ?? String(level);
  }
  protected readonly installing = signal(false);
  protected readonly installMsg = signal<{ ok: boolean; text: string } | null>(null);

  protected setMinEx(e: Event): void {
    const raw = this.val(e).trim();
    const n = Number(raw);
    this.minEx.set(raw === '' || !Number.isFinite(n) || n < 0 ? null : n);
  }

  protected async install(): Promise<void> {
    this.installing.set(true);
    this.installMsg.set(null);
    try {
      const path = await this.api.installLootFilter(this.minEx(), this.strictness(), this.tiers());
      this.installMsg.set({ ok: true, text: T.writtenTo(path) });
    } catch (e) {
      this.installMsg.set({ ok: false, text: errText(e) });
    } finally {
      this.installing.set(false);
    }
  }

  protected value(e: LootEntryDto): string { return fmtValue(e.valueDiv, e.valueEx); }
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected isOpen(e: Event): boolean { return (e.target as HTMLDetailsElement).open; }
}

/** Bounds are in the site's unit, so each unit keeps its own. */
const TIERS_KEY = IN_DIV ? 'loot.filterTiers' : `loot.filterTiers.${UNIT}`;
function loadTiers(): (number | null)[] {
  try {
    const v = JSON.parse(localStorage.getItem(TIERS_KEY) ?? 'null') as unknown;
    if (Array.isArray(v) && v.length === 3) return v.map((x) => (typeof x === 'number' && x > 0 ? x : null));
  } catch { /* ignore a malformed value */ }
  return [null, null, null];
}
function saveTiers(v: (number | null)[]): void {
  try { localStorage.setItem(TIERS_KEY, JSON.stringify(v)); } catch { /* storage may be off */ }
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.detail || e.message;
  return e instanceof Error ? e.message : String(e);
}
