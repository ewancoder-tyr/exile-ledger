import { TestBed } from '@angular/core/testing';
import { GORE_LINES, GoreLoaderComponent } from './gore-loader.component';

describe('GoreLoaderComponent', () => {
  it('announces loading with a grim caption, or a fixed one', () => {
    const f = TestBed.createComponent(GoreLoaderComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[role=status]')).not.toBeNull();
    expect(GORE_LINES).toContain(el.querySelector('.caption')!.textContent!.trim());
    f.componentRef.setInput('text', 'Summoning the vendor…');
    f.detectChanges();
    expect(el.querySelector('.caption')!.textContent!.trim()).toBe('Summoning the vendor…');
  });
});
