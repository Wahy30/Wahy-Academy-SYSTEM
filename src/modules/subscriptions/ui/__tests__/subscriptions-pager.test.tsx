// ترقيم الاشتراكات: «1-100 من 153» وأسهم بدل سطر «ضيّق الفلاتر» المكتوب بإيد (قرار المالك ٨ ديسمبر ٢٠٢٦).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { PagedSubscriptions } from '../SubscriptionList';
import { defaultSubscriptions } from '../validation';
import { me, response, sub, subLabels } from './fixtures';
import type { Subscription } from '../types';
import { visible } from '../../../../web/__tests__/bidi-text';

const row = (i: number): Subscription => ({ ...sub, id: 'fictional-sub-' + i, start_date: '2026-01-0' + i });
const first = { rows: [row(1), row(2)], limitReached: true, next: { start_date: '2026-01-02', id: 'fictional-sub-2' }, total: 153 };
const query = { ...defaultSubscriptions(), limit: 2 };
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const mount = (base: typeof first) => act(async () => root.render(<PagedSubscriptions me={me()} base={base} query={query} labels={subLabels} onOpen={() => {}} />));
const next = () => host.querySelector('.control-panel-next') as HTMLButtonElement;
const prev = () => host.querySelector('.control-panel-previous') as HTMLButtonElement;
const ids = () => [...host.querySelectorAll('[data-id^="fictional-sub-"]')].map((e) => e.getAttribute('data-id'));

describe('subscriptions pager', () => {
  it('سطر ترقيم واحد بالمدى، ومفيش «ضيّق الفلاتر» ولا «عرض المزيد»', async () => {
    await mount(first);
    const range = [...host.querySelectorAll('.wahy-odoo-range')];
    expect(range).toHaveLength(1);
    const text = visible(range[0]!.textContent);
    expect(text).toContain('1');
    expect(text).toContain('2');
    expect(text).toContain('153');
    expect(host.textContent).not.toContain('ضيّق الفلاتر');
    expect(host.textContent).not.toContain('عرض المزيد');
    expect(prev().disabled).toBe(true);
    expect(next().disabled).toBe(false);
  });
  it('الصفحة اللي بعدها بتيجي بمؤشر السيرفر، وبتتحل مكان اللي قبلها، وآخر صفحة بتقول إنها الأخيرة', async () => {
    const spy = vi.spyOn(client, 'listSubscriptions').mockResolvedValue({ rows: [row(3)], limitReached: false, total: 153 });
    await mount(first);
    await act(async () => { next().click(); });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![3]).toEqual({ start_date: '2026-01-02', id: 'fictional-sub-2' });
    expect(ids()).toEqual(['fictional-sub-3']);
    expect(next().disabled).toBe(true);
    expect(host.textContent).toContain('دي آخر صفحة');
  });
  it('العميل بيبعت المؤشر ويرجّع مؤشر السيرفر زي ما هو', async () => {
    const f = vi.fn(async (_url: string) => response({ subscriptions: [{ ...sub }], total: 5, next_cursor: '2026-01-01|fictional-sub-9' }));
    vi.stubGlobal('fetch', f);
    const page = await client.listSubscriptions(me(), { ...defaultSubscriptions(), limit: 1 }, new AbortController().signal, { start_date: '2026-01-02', id: 'fictional-sub-2' });
    const called = new URL(f.mock.calls[0]![0] as string, 'http://x');
    expect(called.searchParams.get('after')).toBe('2026-01-02|fictional-sub-2');
    expect(page.next).toEqual({ start_date: '2026-01-01', id: 'fictional-sub-9' });
    expect(page.total).toBe(5);
  });
});
