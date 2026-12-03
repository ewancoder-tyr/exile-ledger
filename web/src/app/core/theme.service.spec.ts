import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { THEME_COLOR, THEME_KEY, ThemeService } from './theme.service';

/** A document whose window reports the given OS preference and has an in-memory localStorage. */
function fakeDoc(prefersLight: boolean, stored: string | null = null) {
  const store = new Map<string, string>(stored ? [[THEME_KEY, stored]] : []);
  const doc = document.implementation.createHTMLDocument('t');
  const meta = doc.createElement('meta');
  meta.name = 'theme-color';
  doc.head.appendChild(meta);
  const view = {
    matchMedia: (q: string) => ({ matches: prefersLight && q.includes('light'), addEventListener: () => {}, removeEventListener: () => {} }),
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  };
  Object.defineProperty(doc, 'defaultView', { value: view });
  return { doc, store, meta };
}

function make(prefersLight: boolean, stored: string | null = null) {
  const f = fakeDoc(prefersLight, stored);
  TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: f.doc }] });
  return { ...f, svc: TestBed.inject(ThemeService) };
}

describe('ThemeService', () => {
  it('defaults to the OS preference when nothing is saved', () => {
    expect(make(true).svc.theme()).toBe('light');
    TestBed.resetTestingModule();
    const { svc, doc, meta } = make(false);
    expect(svc.theme()).toBe('dark');
    expect(doc.documentElement.dataset['theme']).toBe('dark');
    expect(meta.getAttribute('content')).toBe(THEME_COLOR.dark);
  });

  it('a saved pick wins over the OS preference', () => {
    expect(make(true, 'dark').svc.theme()).toBe('dark');
  });

  it('toggle switches, persists and updates the root attribute and theme-color', () => {
    const { svc, doc, store, meta } = make(false);
    svc.toggle();
    expect(svc.theme()).toBe('light');
    expect(store.get(THEME_KEY)).toBe('light');
    expect(doc.documentElement.dataset['theme']).toBe('light');
    expect(meta.getAttribute('content')).toBe(THEME_COLOR.light);
    svc.toggle();
    expect(store.get(THEME_KEY)).toBe('dark');
  });

  it('ignores a corrupt saved value', () => {
    expect(make(true, 'purple').svc.theme()).toBe('light');
  });
});
