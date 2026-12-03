import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { NEVER, of } from 'rxjs';
import { ApiError, ApiService } from '../api/api.service';
import type { ProfileDto } from '../api/types';
import { PushSection, toDto } from './account.sections';
import { SettingsPage, fromTbilisiInput, parseIntOrNull, toTbilisiInput } from './settings.page';

describe('settings helpers', () => {
  it('shows unix seconds as Asia/Tbilisi wall clock (UTC+4)', () => {
    expect(toTbilisiInput(1797022800)).toBe('2026-12-12T01:00'); // 2026-12-11 21:00 UTC
    expect(toTbilisiInput(1796310000)).toBe('2026-12-03T19:00');
    expect(toTbilisiInput(null)).toBe('');
  });

  it('reads a Tbilisi wall-clock input back to unix seconds UTC', () => {
    expect(fromTbilisiInput('2026-12-12T01:00')).toBe(1797022800);
    expect(fromTbilisiInput('2026-12-12T01:00:30')).toBe(1797022830);
    expect(fromTbilisiInput('')).toBeNull();
    expect(fromTbilisiInput('garbage')).toBeNull();
  });

  it('round-trips', () => {
    for (const t of [1797022800, 1733536800, 1788559200]) expect(fromTbilisiInput(toTbilisiInput(t))).toBe(t);
  });

  it('parses optional integers', () => {
    expect(parseIntOrNull('')).toBeNull();
    expect(parseIntOrNull(' 12 ')).toBe(12);
    expect(parseIntOrNull('12.7')).toBe(12);
    expect(parseIntOrNull('x')).toBeNull();
  });
});

const profile: ProfileDto = {
  league: null, plannedLeagueName: 'PoE2 1.0', plannedStart: 1797022800,
  milestones: [{ label: 'Campaign done', day: 10 }], stopDay: 56, objective: 'accumulate', characterLevel: null,
  actionsPerSession: 3, exReserve: 50, lootMinEx: 10, updatedAt: 1796309863,
};

/** ApiService mock for a signed-in user with no Telegram link. */
function accountApi() {
  return {
    me: vi.fn().mockResolvedValue({ signedIn: true, name: 'Ivan', authDisabled: false }),
    authConfig: vi.fn().mockResolvedValue({ googleClientId: 'cid', authDisabled: false }),
    sessions: vi.fn().mockResolvedValue([
      { id: 1, label: 'Firefox on Linux', createdAt: 1796300000, lastSeenAt: 1796309000, current: true },
      { id: 2, label: 'Chrome on Android', createdAt: 1796200000, lastSeenAt: 1796250000, current: false },
    ]),
    revokeSession: vi.fn().mockResolvedValue(undefined),
    deleteAccount: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    telegram: vi.fn().mockResolvedValue({ available: true, botUsername: 'ledger_bot', linked: false }),
    telegramLink: vi.fn().mockResolvedValue({ code: 'K7Q2XP', botUsername: 'ledger_bot', expiresInSeconds: 600 }),
    telegramUnlink: vi.fn().mockResolvedValue(undefined),
    pushKey: vi.fn().mockResolvedValue({ publicKey: 'BKEY' }),
    pushSubscribe: vi.fn().mockResolvedValue(undefined),
    pushUnsubscribe: vi.fn().mockResolvedValue(undefined),
    pushTest: vi.fn().mockResolvedValue({ delivered: 2 }),
  };
}

const swPushOff = { isEnabled: false, subscription: NEVER, requestSubscription: vi.fn(), unsubscribe: vi.fn() };

const btn = (el: HTMLElement, label: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;

describe('SettingsPage', () => {
  let saveProfile: ReturnType<typeof vi.fn>;
  let api: ReturnType<typeof accountApi> & Record<string, unknown>;

  beforeEach(async () => {
    saveProfile = vi.fn();
    api = { ...accountApi(), profile: vi.fn().mockResolvedValue(profile), leagues: vi.fn().mockResolvedValue([]), saveProfile };
    await TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [provideRouter([]), { provide: ApiService, useValue: api }, { provide: SwPush, useValue: swPushOff }],
    }).compileComponents();
  });

  async function render() {
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('account: shows the name and browsers, revokes another browser, deletes the account after confirming', async () => {
    const { fixture, el } = await render();
    expect(el.querySelector('app-account-section strong')?.textContent).toBe('Ivan');
    const rows = Array.from(el.querySelectorAll('app-account-section tbody tr')).map((r) => r.textContent ?? '');
    expect(rows[0]).toContain('Firefox on Linux');
    expect(rows[0]).toContain('this browser');
    expect(rows[1]).toContain('Chrome on Android');

    btn(el, 'revoke')!.click();
    await fixture.whenStable();
    expect(api.revokeSession).toHaveBeenCalledWith(2);
    expect(api.sessions).toHaveBeenCalledTimes(2); // reloaded

    btn(el, 'Delete account…')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('removes your profile and plan, your stash holdings, your Telegram chat link');
    expect(api.deleteAccount).not.toHaveBeenCalled();
    btn(el, 'Yes, delete everything')!.click();
    await fixture.whenStable();
    expect(api.deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('telegram: gets a link code and shows the private and group commands', async () => {
    const { fixture, el } = await render();
    btn(el, 'Link a chat')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('code.cmd')?.textContent).toBe('/link K7Q2XP');
    expect(el.querySelector('code.cmd-group')?.textContent).toBe('/link@ledger_bot K7Q2XP');
    expect(el.querySelector('app-telegram-section a')?.getAttribute('href')).toBe('https://t.me/ledger_bot');
    expect(el.textContent).toContain('expires in 10 min');
  });

  it('telegram: says so when the server runs no bot, and offers unlink when linked', async () => {
    api.telegram.mockResolvedValueOnce({ available: false, botUsername: null, linked: false });
    let r = await render();
    expect(r.el.textContent).toContain('runs no Telegram bot');
    r.fixture.destroy();

    api.telegram.mockResolvedValueOnce({ available: true, botUsername: 'ledger_bot', linked: true });
    r = await render();
    expect(btn(r.el, 'Link another chat')).toBeTruthy();
    btn(r.el, 'Unlink all chats')!.click();
    await r.fixture.whenStable();
    expect(api.telegramUnlink).toHaveBeenCalled();
  });

  it('notifications: explains that push needs the production build when the service worker is off', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Notifications work in the installed / production build');
  });

  it('shows the profile, warns on burn, and shows a server validation error on save', async () => {
    const { fixture, el } = await render();
    expect((el.querySelector('#pstart') as HTMLInputElement).value).toBe('2026-12-12T01:00');
    expect((el.querySelector('#stop') as HTMLInputElement).value).toBe('56');
    expect(el.textContent).toContain('Horizon: advice looks ahead to the next milestone');

    const burn = Array.from(el.querySelectorAll('.seg button')).find((b) => b.textContent?.trim() === 'burn') as HTMLButtonElement;
    burn.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Burn disables trading advice');

    saveProfile.mockRejectedValue(new ApiError(400, '/api/profile', 'stopDay must be 1–1000'));
    const save = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement;
    save.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(saveProfile).toHaveBeenCalledWith(expect.objectContaining({ objective: 'burn', plannedStart: 1797022800 }));
    expect(el.textContent).toContain('stopDay must be 1–1000');
  });
});

describe('PushSection', () => {
  it('subscribes with the server key and posts endpoint + keys, then sends a test', async () => {
    const sub = {
      endpoint: 'https://push.example/abc',
      toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'P', auth: 'A' } }),
    } as unknown as PushSubscription;
    const swPush = { isEnabled: true, subscription: of(null), requestSubscription: vi.fn().mockResolvedValue(sub), unsubscribe: vi.fn() };
    const api = accountApi();
    TestBed.configureTestingModule({
      imports: [PushSection],
      providers: [{ provide: ApiService, useValue: api }, { provide: SwPush, useValue: swPush }],
    });
    const f = TestBed.createComponent(PushSection);
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Off for this device');

    btn(el, 'Turn on')!.click();
    await f.whenStable();
    f.detectChanges();
    expect(swPush.requestSubscription).toHaveBeenCalledWith({ serverPublicKey: 'BKEY' });
    expect(api.pushSubscribe).toHaveBeenCalledWith({ endpoint: 'https://push.example/abc', p256dh: 'P', auth: 'A' });

    btn(el, 'Send test')!.click();
    await f.whenStable();
    f.detectChanges();
    expect(el.textContent).toContain('Sent to 2 devices.');
  });

  it('maps a subscription to the server DTO', () => {
    const sub = { endpoint: 'https://e', toJSON: () => ({ keys: { p256dh: 'x', auth: 'y' } }) } as unknown as PushSubscription;
    expect(toDto(sub)).toEqual({ endpoint: 'https://e', p256dh: 'x', auth: 'y' });
  });
});
