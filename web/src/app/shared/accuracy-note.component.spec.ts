import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AccuracyDto } from '../api/types';
import { acc } from './accuracy.fixture.spec-helper';
import { accuracyLine, bandSentence, findSpan, hitText, rate, smallSample } from './accuracy';
import { AccuracyBadgeComponent, AccuracyNoteComponent } from './accuracy-note.component';


describe('accuracy text', () => {
  it('formats rates, the band and the line', () => {
    expect(rate(0.8265, 1412)).toBe('83%');
    expect(rate(1, 5)).toBe('5 of 5');
    expect(rate(null, 0)).toBe('—');
    expect(hitText(acc())).toBe('right 83%');
    expect(hitText(acc(), 'all')).toBe('right 78%');
    expect(hitText(acc({ confident: 0, confidentHit: null }))).toBe('right 78%');
    expect(accuracyLine(acc())).toBe('right 83% · 80% landed -67%…+203% of the prediction · 5 leagues');
    expect(accuracyLine(acc(), 'hold')).toBe('"hold X instead of Divines" beat Divines 3 of 4 · median +145% after costs · 5 leagues');
    expect(bandSentence(acc())).toBe('80% of past predictions like this (day 0–3 → day 7–14) landed between -67% and +203% of the predicted price.');
    expect(bandSentence(null)).toBe('');
  });

  it('flags small samples and finds spans by label', () => {
    expect(smallSample(acc())).toBe(false);
    expect(smallSample(acc(), 'hold')).toBe(true);
    expect(smallSample(acc({ leagues: 2 }))).toBe(true);
    expect(smallSample(acc({ predictions: 5 }))).toBe(true);
    const spans = [acc(), acc({ mode: 'forward' }), acc({ to: 'day 3–7' })];
    expect(findSpan(spans, 'currency', 'loo', 'day 0–3', 'day 3–7')).toBe(spans[2]);
    expect(findSpan(spans, 'unique', 'loo', 'day 0–3', 'day 3–7')).toBeNull();
  });
});

describe('AccuracyNoteComponent', () => {
  async function render(a: AccuracyDto | null, focus: 'direction' | 'hold' = 'direction') {
    TestBed.configureTestingModule({ imports: [AccuracyNoteComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(AccuracyNoteComponent);
    f.componentRef.setInput('acc', a);
    f.componentRef.setInput('focus', focus);
    await f.whenStable();
    return f.nativeElement as HTMLElement;
  }

  it('says "not yet measured" and keeps the unvalidated tag when there is no accuracy', async () => {
    const el = await render(null);
    expect(el.textContent).toContain('not yet measured');
    expect(el.querySelector('.label-tag')!.textContent).toContain('unvalidated');
    expect(el.querySelector('details')).toBeNull();
  });

  it('treats an accuracy without checked predictions as not measured', async () => {
    const el = await render(acc({ predictions: 0, directionHit: null }));
    expect(el.textContent).toContain('not yet measured');
  });

  it('shows the compact line, the summary in the tooltip and body, and a link', async () => {
    const el = await render(acc());
    const summary = el.querySelector('summary')!;
    expect(summary.textContent).toContain('Track record:');
    expect(summary.textContent).toContain('right 83%');
    expect(summary.textContent).toContain('-67%…+203%');
    expect(summary.textContent).not.toContain('few checks');
    expect(summary.title).toContain('Checked on 5 past leagues');
    expect(el.querySelector('.body')!.textContent).toContain('1.0 may behave differently');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/track-record');
    expect(el.querySelector('.label-tag')).toBeNull();
  });

  it('marks small samples and shows counts', async () => {
    const el = await render(acc({ predictions: 5, confident: 5, confidentHit: 1, leagues: 2 }));
    expect(el.textContent).toContain('right 5 of 5');
    expect(el.textContent).toContain('few checks');
  });

  it('leads with the hold-switch checks for focus=hold', async () => {
    const el = await render(acc(), 'hold');
    expect(el.textContent).toContain('beat Divines 3 of 4');
    expect(el.textContent).toContain('few checks');
  });
});

describe('AccuracyBadgeComponent', () => {
  it('renders a chip with the margin in its tooltip, nothing for null', async () => {
    TestBed.configureTestingModule({ imports: [AccuracyBadgeComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(AccuracyBadgeComponent);
    f.componentRef.setInput('acc', acc({ kind: 'unique', directionHit: 0.95 }));
    await f.whenStable();
    const a = (f.nativeElement as HTMLElement).querySelector('a')!;
    expect(a.textContent).toContain('right 95%');
    expect(a.title).toContain('landed between -67% and +203%');
    f.componentRef.setInput('acc', null);
    await f.whenStable();
    expect((f.nativeElement as HTMLElement).querySelector('a')).toBeNull();
  });
});
