import { afterEach, describe, expect, it, vi } from 'vitest';
import { advanceApiSession, api, errorText, HttpError, onSessionExpired } from '../api';
const PRIVATE = 'FICTIONAL_PRIVATE_SENTINEL';
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('client privacy boundaries', () => {
  it('does_not_log_or_expose_raw_server_error', async () => {
    const logs = ['log', 'warn', 'error', 'info', 'debug'] as const;
    const spies = logs.map(k => vi.spyOn(console, k).mockImplementation(() => {}));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'validation', message: PRIVATE } }), { status: 400 })));
    const error = await api('POST', '/families', { parent_name: PRIVATE }).catch(e => e);
    if (!(error instanceof HttpError)) throw new Error('Expected HttpError');
    expect(error.message).not.toContain(PRIVATE); expect(errorText(error)).toBe('فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
  it('does_not_persist_personal_data_and_disables_http_cache', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const transport = vi.fn(async () => new Response(JSON.stringify({ family: { parent_name: PRIVATE } })));
    vi.stubGlobal('fetch', transport);
    await api('GET', '/families');
    expect(transport).toHaveBeenCalledWith('/api/families', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
    expect(storage).not.toHaveBeenCalled();
  });
  it('ignores_unauthorized_response_from_previous_session', async () => {
    const pending = deferred<Response>(), expired = vi.fn(), off = onSessionExpired(expired);
    try {
      vi.stubGlobal('fetch', vi.fn(() => pending.promise));
      const read = api('GET', '/families').catch(e => e); advanceApiSession();
      pending.resolve(new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 })); await read;
      expect(expired).not.toHaveBeenCalled();
    } finally { off(); }
  });
  it('ignores_aborted_request_unauthorized_response', async () => {
    const pending = deferred<Response>(), expired = vi.fn(), off = onSessionExpired(expired), controller = new AbortController();
    try {
      vi.stubGlobal('fetch', vi.fn(() => pending.promise));
      const read = api('GET', '/families', undefined, controller.signal).catch(e => e); controller.abort();
      pending.resolve(new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 })); await read;
      expect(expired).not.toHaveBeenCalled();
    } finally { off(); }
  });
  it('auth_validation_does_not_expire_active_session', async () => {
    const expired = vi.fn(), off = onSessionExpired(expired);
    try {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'unauthorized' } }), { status: 401 })));
      await api('POST', '/auth/password', {}).catch(() => null); expect(expired).not.toHaveBeenCalled();
    } finally { off(); }
  });
});
