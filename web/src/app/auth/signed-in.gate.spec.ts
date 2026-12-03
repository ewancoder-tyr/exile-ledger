import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { ApiService } from '../api/api.service';
import { AccountWidgetComponent } from './account-widget.component';
import { SignedInGate } from './signed-in.gate';

@Component({ selector: 'app-private', template: `<p class="private">private page</p>` })
class PrivatePage {}

@Component({ selector: 'app-host', imports: [RouterOutlet], template: `<router-outlet />` })
class Host {}

function api(me: unknown, config: unknown = { googleClientId: null, authDisabled: false }) {
  return { onUnauthorized: null, me: vi.fn().mockResolvedValue(me), authConfig: vi.fn().mockResolvedValue(config), signOut: vi.fn().mockResolvedValue(undefined) };
}

async function renderAt(apiMock: ReturnType<typeof api>, url: string) {
  TestBed.configureTestingModule({
    imports: [Host],
    providers: [
      { provide: ApiService, useValue: apiMock },
      provideRouter([
        { path: '', component: SignedInGate, children: [
          { path: '', component: PrivatePage, data: { signIn: { heading: 'Welcome to exile-ledger', what: 'the Today page' } } },
        ] },
        { path: 'overview', component: PrivatePage },
      ]),
    ],
  });
  const f = TestBed.createComponent(Host);
  await TestBed.inject(Router).navigateByUrl(url);
  await f.whenStable();
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement };
}

describe('SignedInGate', () => {
  it('anonymous: shows the sign-in panel with links to the public market pages, not the page', async () => {
    const { el } = await renderAt(api({ signedIn: false, name: null, authDisabled: false }), '/');
    expect(el.querySelector('.private')).toBeNull();
    expect(el.querySelector('h1')?.textContent).toBe('Welcome to exile-ledger');
    expect(el.textContent).toContain('belong to your account');
    expect(el.textContent).toContain('sign-in not configured'); // googleClientId null
    const links = Array.from(el.querySelectorAll('app-sign-in-panel a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/overview', '/market', '/uniques', '/plan', '/longterm']);
  });

  it('signed in: renders the page', async () => {
    const { el } = await renderAt(api({ signedIn: true, name: 'Ivan', authDisabled: false }), '/');
    expect(el.querySelector('.private')?.textContent).toBe('private page');
    expect(el.querySelector('app-sign-in-panel')).toBeNull();
  });
});

describe('AccountWidgetComponent', () => {
  async function render(me: unknown, config: unknown) {
    TestBed.configureTestingModule({
      imports: [AccountWidgetComponent],
      providers: [provideRouter([]), { provide: ApiService, useValue: api(me, config) }],
    });
    const f = TestBed.createComponent(AccountWidgetComponent);
    await f.whenStable();
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('shows the name and sign out when signed in', async () => {
    const el = await render({ signedIn: true, name: 'Ivan', authDisabled: false }, { googleClientId: 'cid', authDisabled: false });
    expect(el.querySelector('a.name')?.textContent).toBe('Ivan');
    expect(el.querySelector('button')?.textContent).toBe('sign out');
  });

  it('shows a sign-in button when anonymous, or says sign-in is not configured', async () => {
    let el = await render({ signedIn: false, name: null, authDisabled: false }, { googleClientId: 'cid', authDisabled: false });
    expect(el.querySelector('button')?.textContent).toBe('Sign in');
    TestBed.resetTestingModule();
    el = await render({ signedIn: false, name: null, authDisabled: false }, { googleClientId: null, authDisabled: false });
    expect(el.textContent).toContain('sign-in not configured');
  });

  it('local mode: name "local" and no sign out', async () => {
    const el = await render({ signedIn: true, name: 'local', authDisabled: true }, { googleClientId: null, authDisabled: true });
    expect(el.querySelector('a.name')?.textContent).toBe('local');
    expect(el.querySelector('button')).toBeNull();
  });
});
