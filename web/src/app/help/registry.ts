import type { PageHelp, Term } from './help.types';
import { MARKET_PAGES, MARKET_TERMS } from './pages/market';
import { PLAY_PAGES, PLAY_TERMS } from './pages/play';
import { RESEARCH_PAGES, RESEARCH_TERMS } from './pages/research';
import { SETUP_PAGES, SETUP_TERMS } from './pages/setup';
import { dict } from '../core/i18n';

/** Every page's help, most important first: the order of the Help page. */
export const PAGES: readonly PageHelp[] = [...PLAY_PAGES, ...MARKET_PAGES, ...RESEARCH_PAGES, ...SETUP_PAGES];

/** Page-specific glossary entries, merged into the core glossary by `term()`. */
export const PAGE_TERMS: Readonly<Record<string, Term>> = { ...PLAY_TERMS, ...MARKET_TERMS, ...RESEARCH_TERMS, ...SETUP_TERMS };

export function pageHelp(key: string): PageHelp | null {
  return PAGES.find((p) => p.key === key) ?? null;
}

type Group = { key: PageHelp['group']; label: string; blurb: string };
export const GROUPS: readonly Group[] = dict<readonly Group[]>({
  en: [
    { key: 'play', label: 'Play', blurb: 'Your stash, your drops, your next session: advice sized to you.' },
    { key: 'market', label: 'Market', blurb: 'What the economy is doing right now, item by item.' },
    { key: 'research', label: 'Research', blurb: 'What past leagues teach, and how far to trust it.' },
    { key: 'setup', label: 'Setup', blurb: 'Tell the site your plan; check the data is fresh.' },
  ],
  ru: [
    { key: 'play', label: 'Игра', blurb: 'Ваш тайник, ваш дроп, ваша следующая сессия: советы с учётом ваших запасов.' },
    { key: 'market', label: 'Рынок', blurb: 'Что экономика делает прямо сейчас, предмет за предметом.' },
    { key: 'research', label: 'Исследования', blurb: 'Чему учат прошлые лиги и насколько этому можно верить.' },
    { key: 'setup', label: 'Настройка', blurb: 'Расскажите сайту свой план; проверьте, что данные свежие.' },
  ],
});
