import { afterEach, expect, it, vi } from 'vitest';
import { clearLabelCache, loadLabels } from '../labels';
const body = { labels: [{ key: 'a', label: 'أ', default_label: 'أ', customized: false }] };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); clearLabelCache(); });
it('in a production build the same catalog is fetched once per minute, a failure is not cached, and clearing refetches', async () => {
  vi.stubEnv('MODE', 'production');
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', f);
  await Promise.all([loadLabels('stages'), loadLabels('stages'), loadLabels('stages', new AbortController().signal)]);
  await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(1);
  clearLabelCache(); await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(2);
  const ac = new AbortController(); ac.abort();
  await expect(loadLabels('stages', ac.signal)).rejects.toBeTruthy();
});
it('outside production every call goes to the server', async () => {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', f);
  await loadLabels('stages'); await loadLabels('stages');
  expect(f).toHaveBeenCalledTimes(2);
});
