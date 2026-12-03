import { TestBed } from '@angular/core/testing';
import { ApiError, ApiService } from '../api/api.service';
import { AuthService, deviceLabel } from './auth.service';

describe('deviceLabel', () => {
  it('prefers userAgentData brands and platform, skipping the GREASE and Chromium brands', () => {
    expect(deviceLabel({
      userAgent: 'x',
      userAgentData: { brands: [{ brand: 'Not)A;Brand', version: '99' }, { brand: 'Chromium', version: '140' }, { brand: 'Google Chrome', version: '140' }], platform: 'Linux' },
    })).toBe('Chrome on Linux');
    expect(deviceLabel({ userAgent: 'x', userAgentData: { brands: [{ brand: 'Chromium', version: '140' }], platform: 'Windows' } })).toBe('Chromium on Windows');
  });

  it('falls back to the UA string', () => {
    expect(deviceLabel({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0' })).toBe('Firefox on Linux');
    expect(deviceLabel({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1' }))
      .toBe('Safari on iOS');
    expect(deviceLabel({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0' }))
      .toBe('Edge on Windows');
    expect(deviceLabel(undefined)).toBe('unknown browser');
  });
});

describe('AuthService', () => {
  function setup(me: unknown, config: unknown = { googleClientId: 'cid.apps.googleusercontent.com', authDisabled: false }) {
    const api = {
      onUnauthorized: null as (() => void) | null,
      me: vi.fn().mockResolvedValue(me),
      authConfig: vi.fn().mockResolvedValue(config),
      signInGoogle: vi.fn(),
      signOut: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    const auth = TestBed.inject(AuthService);
    return { api, auth };
  }

  it('loads /api/me and /api/auth/config at startup', async () => {
    const { auth } = setup({ signedIn: false, name: null, authDisabled: false });
    expect(auth.ready()).toBe(false);
    await vi.waitFor(() => expect(auth.ready()).toBe(true));
    expect(auth.signedIn()).toBe(false);
    expect(auth.clientId()).toBe('cid.apps.googleusercontent.com');
  });

  it('posts the Google credential with a device label, then signs out', async () => {
    const { api, auth } = setup({ signedIn: false, name: null, authDisabled: false });
    api.signInGoogle.mockResolvedValue({ signedIn: true, name: 'Ivan', authDisabled: false });
    expect(await auth.signInWithCredential('jwt')).toBe(true);
    expect(api.signInGoogle).toHaveBeenCalledWith({ credential: 'jwt', label: expect.any(String) });
    expect(auth.signedIn()).toBe(true);
    expect(auth.name()).toBe('Ivan');

    await auth.signOut();
    expect(api.signOut).toHaveBeenCalled();
    expect(auth.signedIn()).toBe(false);
  });

  it('reports a rejected Google token without signing in', async () => {
    const { api, auth } = setup({ signedIn: false, name: null, authDisabled: false });
    api.signInGoogle.mockRejectedValue(new ApiError(401, '/api/auth/google'));
    expect(await auth.signInWithCredential('bad')).toBe(false);
    expect(auth.signedIn()).toBe(false);
    expect(auth.error()).toContain('Google did not confirm');
  });

  it('drops the session when any request gets 401, but not in local (auth disabled) mode', async () => {
    const { api, auth } = setup({ signedIn: true, name: 'Ivan', authDisabled: false });
    await vi.waitFor(() => expect(auth.signedIn()).toBe(true));
    api.onUnauthorized!();
    expect(auth.signedIn()).toBe(false);

    TestBed.resetTestingModule();
    const local = setup({ signedIn: true, name: 'local', authDisabled: true }, { googleClientId: null, authDisabled: true });
    await vi.waitFor(() => expect(local.auth.signedIn()).toBe(true));
    local.api.onUnauthorized!();
    expect(local.auth.signedIn()).toBe(true);
    expect(local.auth.authDisabled()).toBe(true);
  });
});
