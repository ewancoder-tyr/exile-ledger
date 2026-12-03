import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { COMFORT_SCALE, DENSITY_KEY, DensityService } from './density.service';

function make(width: number, stored: string | null = null) {
  const store = new Map<string, string>(stored ? [[DENSITY_KEY, stored]] : []);
  const doc = document.implementation.createHTMLDocument('t');
  const view = {
    innerWidth: width,
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  };
  Object.defineProperty(doc, 'defaultView', { value: view });
  TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: doc }] });
  return { doc, store, svc: TestBed.inject(DensityService) };
}

describe('DensityService', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('defaults to compact on a desktop and comfort on a phone', () => {
    const { svc, doc } = make(1920);
    expect(svc.density()).toBe('compact');
    expect(svc.scale()).toBe(1);
    expect(doc.documentElement.dataset['density']).toBe('compact');
    TestBed.resetTestingModule();
    expect(make(400).svc.density()).toBe('comfort');
  });

  it('a saved pick wins over the screen width', () => {
    expect(make(400, 'compact').svc.density()).toBe('compact');
    TestBed.resetTestingModule();
    expect(make(1920, 'comfort').svc.density()).toBe('comfort');
  });

  it('toggle switches, persists, updates the root attribute and the scale', () => {
    const { svc, doc, store } = make(1920);
    svc.toggle();
    expect(svc.density()).toBe('comfort');
    expect(svc.scale()).toBe(COMFORT_SCALE);
    expect(store.get(DENSITY_KEY)).toBe('comfort');
    expect(doc.documentElement.dataset['density']).toBe('comfort');
    svc.toggle();
    expect(store.get(DENSITY_KEY)).toBe('compact');
  });
});
