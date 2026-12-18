import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../api/api.service';
import { ViewService } from '../core/view.service';
import type { DecideRowDto, HoldingInputDto, ItemNameDto, ParseResultDto } from '../api/types';
import { ClockService } from '../core/clock.service';
import { fmtTime, signClass } from '../core/format';
import { FORMAT_PIPES } from '../core/pipes';
import { matchesAll, searchTerms } from '../core/search';
import { LoadStateComponent } from '../shared/load-state.component';
import { PoedbLinkComponent } from '../shared/poedb-link.component';
import { PageHelpComponent } from '../help/page-help.component';
import { TermDirective } from '../help/tip';
import { LeagueService } from '../core/league.service';
import { verdictCls, verdictTerm } from './decide.page';
import { dict, tr } from '../core/i18n';
import { PriceTipDirective } from '../shared/price-tip.directive';
import { O, U } from '../core/unit';

const STASH_AI_PROMPT_EN = `I'm sending screenshots of my Path of Exile 2 stash tabs (currency tab and other tabs). Read every item you can see and output a list for import.

Rules:
- One line per item: <exact English in-game name> <total quantity>. Example: Divine Orb 12
- Use the full in-game name (Divine Orb, Exalted Orb, Chaos Orb, Orb of Alchemy, Omen of Light, Essence of the Body, Soul Core of Tacati, …). Never abbreviate.
- Quantity is the stack number in the corner of each slot; a slot without a number counts as 1. Add up the same item across all slots and screenshots.
- Include currency, omens, essences, runes, soul cores, catalysts, fragments, splinters, uncut gems and other stackable items.
- Skip all equipment (weapons, armour, jewellery, flasks, charms, jewels), uniques included: price-check those on the Loot page instead.
- If you are not sure of a name or number, do not guess: put that line at the end after a line UNSURE: so I can check it.
- Output only the list: no headings, no explanations, no markdown, no code block.`;

// Russian prompt: the answer must still use the English in-game names (the parser matches them) and the UNSURE: marker.
const STASH_AI_PROMPT_RU = `Я отправляю скриншоты вкладок своего тайника в Path of Exile 2 (вкладка валюты и другие вкладки). Прочитай все предметы, которые видно, и выведи список для импорта.

Правила:
- Одна строка на предмет: <точное английское игровое название> <общее количество>. Пример: Divine Orb 12
- Используй полное английское игровое название (Divine Orb, Exalted Orb, Chaos Orb, Orb of Alchemy, Omen of Light, Essence of the Body, Soul Core of Tacati, …), даже если на скриншотах игра на другом языке. Никогда не сокращай.
- Количество — число в углу каждой ячейки; ячейка без числа считается за 1. Сложи один и тот же предмет по всем ячейкам и скриншотам.
- Включи валюту, знамения (omens), эссенции, руны, ядра душ (soul cores), катализаторы, фрагменты, осколки, неограненные камни и другие складываемые предметы.
- Пропусти всё снаряжение (оружие, броню, бижутерию, флаконы, талисманы, самоцветы), включая уникальные: их цену проверяют на странице «Добыча».
- Если не уверен в названии или числе, не угадывай: помести такую строку в конец, после строки UNSURE:, чтобы я её проверил.
- Выведи только список: без заголовков, без пояснений, без markdown, без блока кода.`;

/** Prompt for any vision-capable AI assistant; its answer is pasted into the box and parsed as usual. */
export const STASH_AI_PROMPT = tr(STASH_AI_PROMPT_EN, STASH_AI_PROMPT_RU);

const T = dict({
  en: {
    title: 'Stash',
    sub1: 'what you hold, so ', today: 'Today', sub2: ' can size its advice',
    intro: 'Path of Exile 2 has no official stash API, and this tool never reads the game, so you enter holdings by hand: paste a list (or an item copied in game with Ctrl+C) below, or add items one by one. Update them every few days.',
    holdings: 'Holdings',
    oldest: (t: string) => `oldest entry ${t}`,
    empty: 'No holdings yet. Paste or add some below.',
    item: 'Item', category: 'Category', qty: 'Qty', price: 'Price ({U})', value: 'Value ({U})',
    verdictTip: 'From Decide, with the shared span and rules: hover a verdict for the reason', verdict: 'Verdict',
    expectedTip: 'The shared headline: the same Expected Decide and every other page show for this item over the span', expected: 'Expected',
    qtyOf: (n: string) => 'Quantity of ' + n,
    remove: 'remove', removeAll: 'Remove all',
    noPrice: 'Items without a current price show — and are left out of the total.',
    seeVerdicts: 'See verdicts for everything you hold →',
    paste: 'Paste',
    pasteHint1: 'One item per line, or comma-separated: ', pasteHint2: '. An item copied in game with Ctrl+C works too.',
    read: 'Read', cancel: 'Cancel',
    recognised: 'Recognised', from: 'from',
    replaceTip: 'Delete every current holding, then store these', replaceAll: 'Replace all',
    addTip: 'Set these quantities; keep other holdings', addUpdate: 'Add / update these',
    nothing: 'Nothing recognised.',
    notRecognised: (n: number) => `Not recognised (${n}):`,
    aiSummary: 'Have an AI read your stash screenshots',
    ai1: 'Take screenshots of your currency tab and your other stash tabs. Send them all to any AI assistant that can read images, together with the prompt below, then paste its answer into the box above and press Read. Lines it was unsure about come after ',
    ai2: ' and show as not recognised, so you can check them.',
    prompt: 'Prompt', copy: 'Copy', copied: 'Copied.', copyFail: 'Could not copy: select the text and copy it by hand.',
    promptAria: 'AI prompt for stash screenshots',
    addItem: 'Add item', searchPh: 'search item name', searchAria: 'Search item', quantity: 'Quantity', add: 'Add',
    selected: 'Selected:',
    noMatch: (q: string) => `No item matches “${q}”.`,
    addNote: 'Adding an item you already hold sets its quantity to the new value.',
    qtyErr: 'Quantity must be a number ≥ 0.',
    confirmClear: 'Remove every holding?',
    saved: 'Saved.',
  },
  ru: {
    title: 'Тайник',
    sub1: 'что у вас есть, чтобы страница ', today: 'Сегодня', sub2: ' учитывала это в советах',
    intro: 'В Path of Exile 2 нет официального API тайника, а этот сайт никогда не читает игру, поэтому запасы вводятся вручную: вставьте список (или предмет, скопированный в игре через Ctrl+C) ниже либо добавляйте предметы по одному. Обновляйте их раз в несколько дней.',
    holdings: 'Запасы',
    oldest: (t) => `самая старая запись ${t}`,
    empty: 'Запасов пока нет. Вставьте или добавьте их ниже.',
    item: 'Предмет', category: 'Категория', qty: 'Кол-во', price: 'Цена ({U})', value: 'Стоимость ({U})',
    verdictTip: 'Из «Решить», с общим периодом и правилами: наведите на вердикт, чтобы увидеть причину', verdict: 'Вердикт',
    expectedTip: 'Общее главное число: то же Ожидаемое, что «Решить» и все остальные страницы показывают для этого предмета за период', expected: 'Ожидаемое',
    qtyOf: (n) => 'Количество: ' + n,
    remove: 'убрать', removeAll: 'Убрать всё',
    noPrice: 'Предметы без текущей цены показаны как — и не входят в итог.',
    seeVerdicts: 'Вердикты для всего, что у вас есть →',
    paste: 'Вставка',
    pasteHint1: 'Один предмет на строку или через запятую: ', pasteHint2: '. Подойдёт и предмет, скопированный в игре через Ctrl+C.',
    read: 'Прочитать', cancel: 'Отмена',
    recognised: 'Распознано', from: 'из',
    replaceTip: 'Удалить все текущие запасы и сохранить эти', replaceAll: 'Заменить всё',
    addTip: 'Задать эти количества; остальные запасы не трогать', addUpdate: 'Добавить / обновить эти',
    nothing: 'Ничего не распознано.',
    notRecognised: (n) => `Не распознано (${n}):`,
    aiSummary: 'Пусть ИИ прочитает скриншоты тайника',
    ai1: 'Сделайте скриншоты вкладки валюты и остальных вкладок тайника. Отправьте их все любому ИИ-ассистенту, который умеет читать изображения, вместе с запросом ниже, затем вставьте его ответ в поле выше и нажмите «Прочитать». Строки, в которых он не уверен, идут после ',
    ai2: ' и показываются как нераспознанные, чтобы вы их проверили.',
    prompt: 'Запрос', copy: 'Копировать', copied: 'Скопировано.', copyFail: 'Не удалось скопировать: выделите текст и скопируйте вручную.',
    promptAria: 'Запрос к ИИ для скриншотов тайника',
    addItem: 'Добавить предмет', searchPh: 'поиск по названию', searchAria: 'Поиск предмета', quantity: 'Количество', add: 'Добавить',
    selected: 'Выбрано:',
    noMatch: (q) => `Нет предметов по запросу «${q}».`,
    addNote: 'Если предмет уже есть, его количество заменяется новым значением.',
    qtyErr: 'Количество должно быть числом ≥ 0.',
    confirmClear: 'Убрать все запасы?',
    saved: 'Сохранено.',
  },
});

@Component({
  selector: 'app-stash-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PriceTipDirective, RouterLink, LoadStateComponent, PoedbLinkComponent, PageHelpComponent, TermDirective, ...FORMAT_PIPES],
  styles: `
    textarea { width: 100%; min-height: 120px; box-sizing: border-box; font: .75rem var(--mono); background: var(--panel-2);
      color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 6px; }
    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
    .qty { width: 90px; }
    .totals { display: flex; gap: 20px; align-items: baseline; flex-wrap: wrap; }
    .totals .big { font: 600 1.125rem var(--mono); }
    .err { color: var(--down); }
    .ok { color: var(--up); }
    .hits { list-style: none; margin: 6px 0 0; padding: 0; max-height: 260px; overflow: auto; border: 1px solid var(--border); border-radius: 4px; }
    .hits li { display: flex; gap: 8px; padding: 3px 8px; cursor: pointer; }
    .hits li:hover, .hits li.on { background: var(--panel-2); }
    .search { width: 280px; }
    .unknown { margin-top: 6px; font-size: .75rem; }
    details.ai { margin-top: 12px; }
    details.ai summary { cursor: pointer; color: var(--ex); }
    details.ai p { margin-top: 6px; }
    .prompt-head { display: flex; gap: 10px; align-items: center; margin-bottom: 4px; }
    textarea.prompt { min-height: 280px; color: var(--muted); resize: vertical; }
    .v { font: .6875rem var(--mono); padding: 0 6px; border-radius: 8px; border: 1px solid var(--border); white-space: nowrap; cursor: help; }
    .v.buy { color: var(--up); border-color: var(--up); }
    .v.sell { color: var(--down); border-color: var(--down); }
    .v.hold { color: var(--accent); border-color: var(--accent); }
    .v.store { color: var(--heading); border-color: var(--heading); font-weight: 600; }
    .v.check { color: var(--warn); border-color: var(--warn); }
    .v.vendor, .v.neutral { color: var(--muted); }
  `,
  template: `
    <div class="panel-head">
      <h1>{{ t.title }}</h1>
      <span class="muted">{{ t.sub1 }}<a routerLink="/">{{ t.today }}</a>{{ t.sub2 }}</span>
    </div>
    <app-page-help key="stash" />
    <div class="note info">
      {{ t.intro }}
    </div>

    @if (error(); as e) { <div class="note err">{{ e }}</div> }

    <section class="panel">
      <div class="panel-head">
        <h2>{{ t.holdings }}</h2>
        @if (h(); as d) {
          <div class="totals" data-help="stash.totals">
            <span class="big" appTerm="wealth" [appPrice]="d.wealthDiv">{{ d.wealthDiv | price }} {{ u }}</span>
            @if (d.wealthEx !== null) { <span class="mono muted">≈ {{ d.wealthEx | compact }} {{ o }}</span> }
            @if (d.oldestUpdate !== null) { <span class="muted" appTerm="oldestEntry">{{ t.oldest(time(d.oldestUpdate)) }}</span> }
          </div>
        }
      </div>
      <app-load-state [res]="holdings" [empty]="!h()?.items?.length" [emptyText]="t.empty">
        <ng-template>
          <div class="table-wrap" data-help="stash.holdings">
            <table class="grid">
              <thead><tr>
                <th>{{ t.item }}</th><th>{{ t.category }}</th><th class="num">{{ t.qty }}</th><th class="num" appTerm="div">{{ t.price }}</th><th class="num">{{ t.value }}</th>
                <th appTerm="verdict" [title]="t.verdictTip">{{ t.verdict }}</th>
                <th class="num" appTerm="expected" [title]="t.expectedTip">{{ t.expected }}</th><th></th>
              </tr></thead>
              <tbody>
                @for (r of rows(); track r.itemId) {
                  <tr>
                    <td class="name"><app-poedb-link class="end" [name]="r.name" />
                      <a [routerLink]="['/item', r.itemId]" [queryParams]="leagues.leagueId() === null ? {} : { league: leagues.leagueId() }">{{ r.name }}</a></td>
                    <td class="muted">{{ r.category }}</td>
                    <td class="num"><input class="qty" type="number" min="0" step="1" [value]="r.qty" [disabled]="busy()"
                      (change)="setQty(r.itemId, $event)" [attr.aria-label]="t.qtyOf(r.name)" /></td>
                    <td class="num" [appPrice]="r.priceDiv">{{ r.priceDiv | price }}</td>
                    <td class="num" [appPrice]="r.valueDiv">{{ r.valueDiv | price }}</td>
                    <td>@if (verdicts().get(r.itemId); as v) {
                      <span [class]="'v ' + cls(v.decision)" [title]="v.reason" [appTerm]="term(v.decision)">{{ v.label }}</span> }</td>
                    <td class="num" [class]="sign(verdicts().get(r.itemId)?.expected)">{{ verdicts().get(r.itemId)?.expected | pct: 0 }}</td>
                    <td><button type="button" [disabled]="busy()" (click)="save([{ itemId: r.itemId, qty: 0 }], false)">{{ t.remove }}</button></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="row">
            <button type="button" [disabled]="busy()" (click)="clearAll()">{{ t.removeAll }}</button>
            <span class="muted">{{ t.noPrice }}</span>
            <a data-help="stash.verdicts" routerLink="/decide" [queryParams]="{ held: 1 }">{{ t.seeVerdicts }}</a>
          </div>
        </ng-template>
      </app-load-state>
    </section>

    <div class="cols-2">
      <section class="panel" data-help="stash.paste">
        <h2>{{ t.paste }}</h2>
        <p class="muted">{{ t.pasteHint1 }}<span class="mono">divine 12, exalted 340, omen of light 1</span>{{ t.pasteHint2 }}</p>
        <textarea [value]="text()" (input)="text.set(val($event))" placeholder="divine 12&#10;exalted 340&#10;omen of light 1"></textarea>
        <div class="row">
          <button type="button" [disabled]="busy() || !text().trim()" (click)="read()">{{ t.read }}</button>
          @if (parsed()) { <button type="button" (click)="parsed.set(null)">{{ t.cancel }}</button> }
        </div>
        @if (parsed(); as p) {
          @if (p.items.length) {
            <table class="grid">
              <thead><tr><th>{{ t.recognised }}</th><th class="num">{{ t.qty }}</th><th class="muted">{{ t.from }}</th></tr></thead>
              <tbody>
                @for (i of p.items; track $index) {
                  <tr><td>{{ i.name }}<app-poedb-link [name]="i.name" /></td><td class="num">{{ i.qty | compact }}</td><td class="muted mono">{{ i.source }}</td></tr>
                }
              </tbody>
            </table>
            <div class="row">
              <button type="button" [disabled]="busy()" (click)="applyParsed(true)" [title]="t.replaceTip">{{ t.replaceAll }}</button>
              <button type="button" [disabled]="busy()" (click)="applyParsed(false)" [title]="t.addTip">{{ t.addUpdate }}</button>
            </div>
          } @else {
            <p class="muted">{{ t.nothing }}</p>
          }
          @if (p.unknown.length) {
            <div class="unknown"><span class="err">{{ t.notRecognised(p.unknown.length) }}</span>
              <span class="mono">{{ p.unknown.join(' · ') }}</span></div>
          }
        }

        <details class="ai" data-help="stash.ai">
          <summary>{{ t.aiSummary }}</summary>
          <p class="muted">{{ t.ai1 }}<span class="mono">UNSURE:</span>{{ t.ai2 }}</p>
          <div class="prompt-head">
            <span class="muted">{{ t.prompt }}</span>
            <button type="button" (click)="copyPrompt()">{{ t.copy }}</button>
            @if (copied(); as c) { <span [class]="c === 'ok' ? 'ok' : 'err'">{{ c === 'ok' ? t.copied : t.copyFail }}</span> }
          </div>
          <textarea class="prompt" readonly [value]="aiPrompt" [attr.aria-label]="t.promptAria" (focus)="selectAll($event)"></textarea>
        </details>
      </section>

      <section class="panel" data-help="stash.add">
        <h2>{{ t.addItem }}</h2>
        <div class="row">
          <input class="search" type="search" [placeholder]="t.searchPh" [value]="q()" (input)="onSearch($event)" [attr.aria-label]="t.searchAria" />
          <input class="qty" type="number" min="0" step="1" [value]="addQty()" (input)="addQty.set(numv($event))" [attr.aria-label]="t.quantity" />
          <button type="button" [disabled]="busy() || !picked() || !(addQty() > 0)" (click)="add()">{{ t.add }}</button>
        </div>
        @if (picked(); as p) { <p class="muted">{{ t.selected }} <strong>{{ p.name }}</strong> ({{ p.category }})</p> }
        @if (hits().length) {
          <ul class="hits">
            @for (n of hits(); track n.itemId) {
              <li [class.on]="picked()?.itemId === n.itemId" (click)="pick(n)"><span>{{ n.name }}</span><span class="muted">{{ n.category }}</span></li>
            }
          </ul>
        } @else if (q().trim() && names.hasValue()) {
          <p class="muted">{{ t.noMatch(q().trim()) }}</p>
        }
        <p class="muted">{{ t.addNote }}</p>
      </section>
    </div>
    @if (msg(); as m) { <p class="ok">{{ m }}</p> }
  `,
})
export class StashPage {
  private readonly api = inject(ApiService);
  private readonly clock = inject(ClockService);
  protected readonly leagues = inject(LeagueService);
  protected readonly cls = verdictCls;
  protected readonly sign = signClass;
  protected readonly term = verdictTerm;
  protected readonly t = T;
  protected readonly u = U;
  protected readonly o = O;

  /** Decide's verdict per held exchange item (the shared span and rules); a failure only leaves the column empty. */
  private readonly view = inject(ViewService);
  private readonly decide = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.decide(abortSignal) });
  protected readonly verdicts = computed(() => {
    const m = new Map<number, DecideRowDto>();
    if (this.decide.hasValue()) for (const r of this.decide.value().rows) if (r.itemId !== null && r.kind === 'currency') m.set(r.itemId, r);
    return m;
  });

  protected readonly holdings = resource({ params: () => this.view.key(), loader: ({ abortSignal }) => this.api.holdings(abortSignal) });
  protected readonly names = resource({ loader: ({ abortSignal }) => this.api.itemNames(abortSignal) });
  protected readonly h = computed(() => (this.holdings.hasValue() ? this.holdings.value() : null));
  protected readonly rows = computed(() =>
    [...(this.h()?.items ?? [])].sort((a, b) => (b.valueDiv ?? -1) - (a.valueDiv ?? -1) || a.name.localeCompare(b.name)));

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly msg = signal<string | null>(null);

  protected readonly text = signal('');
  protected readonly parsed = signal<ParseResultDto | null>(null);

  protected readonly q = signal('');
  protected readonly picked = signal<ItemNameDto | null>(null);
  protected readonly addQty = signal(1);
  protected readonly hits = computed(() => {
    const terms = searchTerms(this.q());
    if (!terms.length || !this.names.hasValue()) return [];
    return this.names.value().filter((n) => matchesAll(terms, n.name, n.category)).slice(0, 30);
  });

  protected time(t: number): string { return fmtTime(t, this.clock.now()); }

  protected readonly aiPrompt = STASH_AI_PROMPT;
  protected readonly copied = signal<'ok' | 'fail' | null>(null);
  protected async copyPrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(STASH_AI_PROMPT);
      this.copied.set('ok');
    } catch {
      this.copied.set('fail');
    }
  }
  protected selectAll(e: Event): void { (e.target as HTMLTextAreaElement).select(); }

  protected setQty(itemId: number, e: Event): void {
    const n = Number((e.target as HTMLInputElement).value);
    if (!Number.isFinite(n) || n < 0) { this.error.set(T.qtyErr); return; }
    void this.save([{ itemId, qty: n }], false);
  }

  protected clearAll(): void {
    if (confirm(T.confirmClear)) void this.save([], true);
  }

  protected async read(): Promise<void> {
    await this.run(async () => {
      this.parsed.set(await this.api.parseHoldings(this.text()));
    });
  }

  protected async applyParsed(replace: boolean): Promise<void> {
    const p = this.parsed();
    if (!p) return;
    const ok = await this.save(p.items.map((i) => ({ itemId: i.itemId, qty: i.qty })), replace);
    if (ok) { this.parsed.set(null); this.text.set(''); }
  }

  protected onSearch(e: Event): void {
    this.q.set(this.val(e));
    this.picked.set(null);
  }
  protected pick(n: ItemNameDto): void {
    this.picked.set(n);
    this.q.set(n.name);
  }
  protected async add(): Promise<void> {
    const p = this.picked();
    if (!p) return;
    if (await this.save([{ itemId: p.itemId, qty: this.addQty() }], false)) { this.picked.set(null); this.q.set(''); this.addQty.set(1); }
  }

  /** Store holdings and show the server's new state. Returns false on error. */
  protected async save(items: HoldingInputDto[], replace: boolean): Promise<boolean> {
    return this.run(async () => {
      this.holdings.set(await this.api.saveHoldings({ items, replace }));
      this.msg.set(T.saved);
    });
  }

  private async run(f: () => Promise<void>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.msg.set(null);
    try {
      await f();
      return true;
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.detail || e.message : String(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected numv(e: Event): number { const n = Number(this.val(e)); return Number.isFinite(n) ? n : 0; }
}
