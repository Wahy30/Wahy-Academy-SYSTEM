// أداء: طلبات الليبلات في نفس الدورة (الأسر بتطلب 6) بتتجمع في طلب واحد في الإنتاج، والنتيجة لكل كتالوج زي ما هي.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearLabelCache, loadLabels } from '../labels';

const lab = (k: string) => [{ key: k, label: 'اسم ' + k, default_label: 'اسم ' + k, customized: false }];
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); clearLabelCache(); });

describe('loadLabels batching (production build)', () => {
  it('six catalogs requested together become ONE request, each caller gets its own list', async () => {
    vi.stubEnv('MODE', 'production');
    const fetchMock = vi.fn(async (url: string) => { const names = new URL(url, 'http://x').searchParams.get('catalogs')!.split(','); return json({ catalogs: Object.fromEntries(names.map(n => [n, lab(n)])) }); });
    vi.stubGlobal('fetch', fetchMock);
    const names = ['stages', 'sources', 'objections', 'child_levels', 'child_goals', 'lost_reasons'] as const;
    const out = await Promise.all(names.map(n => loadLabels(n)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    out.forEach((l, i) => expect(l[0]!.key).toBe(names[i]));
    await loadLabels('stages'); expect(fetchMock).toHaveBeenCalledTimes(1); // الكاش الموجود
  });
  it('a single catalog still uses its own route; a failed batch rejects every caller and is not cached', async () => {
    vi.stubEnv('MODE', 'production');
    const one = vi.fn(async (_u: string) => json({ labels: lab('stages') }));
    vi.stubGlobal('fetch', one);
    expect((await loadLabels('stages'))[0]!.key).toBe('stages');
    expect(String(one.mock.calls[0]![0])).toContain('/settings/labels/stages');
    clearLabelCache();
    const bad = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', bad);
    const r = await Promise.allSettled([loadLabels('stages'), loadLabels('sources')]);
    expect(r.every(x => x.status === 'rejected')).toBe(true);
    expect(bad).toHaveBeenCalledTimes(1);
  });
});
