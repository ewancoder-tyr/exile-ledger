import { Routes } from '@angular/router';
import { SignedInGate } from './auth/signed-in.gate';
import { tr } from './core/i18n';

const title = (en: string, ru: string) => `${tr(en, ru)} · exile-ledger`;

export const routes: Routes = [
  // Personal pages: per account. Anonymous visitors get the sign-in panel (with links to the public pages) instead.
  {
    path: '',
    component: SignedInGate,
    children: [
      { path: '', loadComponent: () => import('./pages/today.page').then((m) => m.TodayPage), title: title('Today', 'Сегодня'),
        data: { signIn: { heading: tr('Welcome to exile-ledger', 'Добро пожаловать в exile-ledger'), what: tr('the Today page (advice sized to your stash and plan)', 'страница «Сегодня» (советы с учётом вашего тайника и плана)') } } },
      { path: 'stash', loadComponent: () => import('./pages/stash.page').then((m) => m.StashPage), title: title('Stash', 'Тайник'),
        data: { signIn: { heading: tr('Sign in to keep your stash', 'Войдите, чтобы вести свой тайник'), what: tr('the Stash page', 'страница «Тайник»') } } },
      { path: 'loot', loadComponent: () => import('./pages/loot.page').then((m) => m.LootPage), title: title('Loot', 'Добыча'),
        data: { signIn: { heading: tr('Sign in for loot advice', 'Войдите, чтобы получать советы по добыче'), what: tr('the Loot page (it reads your level and sell threshold)', 'страница «Добыча» (она учитывает ваш уровень и порог продажи)') } } },
      { path: 'settings', loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage), title: title('Settings', 'Настройки'),
        data: { signIn: { heading: tr('Sign in to change settings', 'Войдите, чтобы менять настройки'), what: tr('Settings', 'страница «Настройки»') } } },
    ],
  },
  // Market pages: public.
  { path: 'overview', loadComponent: () => import('./pages/overview.page').then((m) => m.OverviewPage), title: title('Overview', 'Обзор') },
  { path: 'exchange', loadComponent: () => import('./pages/exchange.page').then((m) => m.ExchangePage), title: title('Currency Exchange', 'Биржа валют') },
  { path: 'market', loadComponent: () => import('./pages/market.page').then((m) => m.MarketPage), title: title('Market', 'Рынок') },
  { path: 'item/:itemId', loadComponent: () => import('./pages/item.page').then((m) => m.ItemPage), title: title('Item', 'Предмет') },
  { path: 'find', loadComponent: () => import('./pages/find.page').then((m) => m.FindPage), title: title('Find', 'Найти') },
  { path: 'decide', loadComponent: () => import('./pages/decide.page').then((m) => m.DecidePage), title: title('Decide', 'Решить') },
  { path: 'uniques', loadComponent: () => import('./pages/uniques.page').then((m) => m.UniquesPage), title: title('Uniques', 'Уникальные') },
  { path: 'plan', loadComponent: () => import('./pages/plan.page').then((m) => m.PlanPage), title: title('Plan ahead', 'План') },
  { path: 'hold', loadComponent: () => import('./pages/hold.page').then((m) => m.HoldPage), title: title('Where to hold', 'Где хранить') },
  { path: 'track-record', loadComponent: () => import('./pages/track-record.page').then((m) => m.TrackRecordPage), title: title('Track record', 'Точность') },
  { path: 'longterm', loadComponent: () => import('./pages/longterm.page').then((m) => m.LongTermPage), title: title('Long term', 'Долгий срок') },
  { path: 'help', loadComponent: () => import('./pages/help.page').then((m) => m.HelpPage), title: title('Help', 'Справка') },
  { path: 'data', loadComponent: () => import('./pages/data.page').then((m) => m.DataPage), title: title('Data health', 'Состояние данных') },
  { path: '**', redirectTo: '' },
];
