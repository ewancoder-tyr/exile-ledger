import { ApiError, ApiService, buildUrl, errorText } from './api.service';

describe('ApiService', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds URLs with path and query parameters', () => {
    expect(buildUrl('/api/leagues/{leagueId}/items/{itemId}/candles', { leagueId: 1, itemId: 9 }, { interval: '1h', numeraire: 'ex', x: undefined }))
      .toBe('/api/leagues/1/items/9/candles?interval=1h&numeraire=ex');
    expect(() => buildUrl('/api/leagues/{leagueId}/overview', {})).toThrow();
  });

  it('returns null for a 404 on optional resources and throws on other errors', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = new ApiService();
    expect(await api.item(1, 9)).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/leagues/1/items/9');
    await expect(api.item(1, 9)).rejects.toThrow('HTTP 500');
  });

  it('maps a lifecycle item without history (row = null) to null', async () => {
    const empty = { row: null, phases: [], perLeague: [] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(empty), { status: 200 })));
    expect(await new ApiService().lifecycleItem(9, false)).toBeNull();
  });

  it('sends the session cookie (same-origin) and turns a 401 ProblemDetails into ApiError, telling the auth hook', async () => {
    const problem = JSON.stringify({ type: 'about:blank', title: 'Unauthorized', status: 401 });
    const fetchMock = vi.fn().mockResolvedValue(new Response(problem, { status: 401, headers: { 'Content-Type': 'application/problem+json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const api = new ApiService();
    const hook = vi.fn();
    api.onUnauthorized = hook;
    const err = await api.today().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).unauthorized).toBe(true);
    expect((err as ApiError).detail).toBe('Unauthorized');
    expect(hook).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });

  it('resolves 204 answers to undefined and sends DELETE to the session URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await new ApiService().revokeSession(7)).toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/me/sessions/7');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'DELETE', credentials: 'same-origin' });
  });

  it('reads error text from JSON strings, ProblemDetails and plain text', () => {
    expect(errorText('"stopDay must be 1–1000"')).toBe('stopDay must be 1–1000');
    expect(errorText('{"title":"Bad","detail":"keys missing"}')).toBe('keys missing');
    expect(errorText('{"title":"Unauthorized"}')).toBe('Unauthorized');
    expect(errorText('oops')).toBe('oops');
    expect(errorText('')).toBe('');
  });
});
