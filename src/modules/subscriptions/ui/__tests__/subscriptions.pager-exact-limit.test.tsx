// ٩ ديسمبر ٢٠٢٦ (QA): آخر صفحة مليانة بالظبط (ليميت ١ على «متوقف»، أو إجمالي من مضاعفات الليميت) كانت
// بتسيب «التالي» شغال، والضغط عليه بيفتح صفحة فاضية «0-N من N». الإجمالي بيقول إن مفيش صف بعد آخر صف.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PagedSubscriptions } from '../SubscriptionList';
import { fakeBackend, me, response, sub, subLabels, urlPath } from './fixtures';
import { defaultSubscriptions } from '../validation';
import type { Subscription } from '../types';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const rows = (n: number, from = 0): Subscription[] => Array.from({ length: n }, (_, i) => ({ ...sub, id: 'fictional-row-' + (from + i) }));
const next = { start_date: sub.start_date, id: sub.id };
const nextButton = () => host.querySelector<HTMLButtonElement>('.control-panel-next')!;
const view = (base: { rows: Subscription[]; total: number; next?: typeof next }) =>
  <PagedSubscriptions me={me()} base={{ ...base, limitReached: false }} query={defaultSubscriptions()} labels={subLabels} onOpen={() => {}} />;

describe('الترقيم عند آخر صفحة مليانة', () => {
  it('صفحة واحدة مليانة والإجمالي 100: «التالي» مقفول', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => fakeBackend(url)));
    await act(async () => root.render(view({ rows: rows(100), total: 100, next })));
    expect(nextButton().disabled).toBe(true);
  });

  it('الصفحة التانية مليانة والسيرفر لسه بيرجّع مؤشر: «التالي» مقفول ومكتوب «دي آخر صفحة»', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const p = urlPath(url);
      if (p === '/api/subscriptions') return response({ subscriptions: rows(100, 100), total: 200, next_cursor: sub.start_date + '|fictional-row-199' });
      return fakeBackend(url);
    }));
    await act(async () => root.render(view({ rows: rows(100), total: 200, next })));
    expect(nextButton().disabled).toBe(false);
    await act(async () => nextButton().click());
    expect(nextButton().disabled).toBe(true);
    expect(host.textContent).toContain('دي آخر صفحة');
  });

  it('الإجمالي أكبر من اللي معروض: «التالي» شغال ومفيش «آخر صفحة»', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => fakeBackend(url)));
    await act(async () => root.render(view({ rows: rows(100), total: 150, next })));
    expect(nextButton().disabled).toBe(false);
    expect(host.textContent).not.toContain('دي آخر صفحة');
  });
});
