// PageHeader: العنوان بيترسم في كل الأوضاع. العيب اللي اتصلح 8 ديسمبر: في وضع الليست كان بيرجع
// null لما مفيش زرار في الهيدر، فالعنوان كان بيختفي من الـDOM (مش بصريًا بس) — ledgerReports
// وledgerAudit طلعوا من غير عنوان صفحة خالص.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageHeader } from '../ui/components';
import { PageTitleProvider } from '../page-title';
import { ListLayoutCtx } from '../page-description';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: React.ReactNode) => act(async () => root.render(node));

describe('PageHeader — العنوان من المسار', () => {
  it('في وضع الليست بلا زرار: العنوان موجود في الـDOM (مش null)', async () => {
    await render(<PageTitleProvider route="كشف حساب الأسرة"><ListLayoutCtx.Provider value={true}><PageHeader /></ListLayoutCtx.Provider></PageTitleProvider>);
    expect(host.querySelector('header.screen-heading--list')).not.toBeNull();
    expect(host.querySelector('h2')?.textContent).toBe('كشف حساب الأسرة');
  });
  it('في وضع الليست بزرار: العنوان والزرار الاتنين موجودين', async () => {
    await render(<PageTitleProvider route="سجل المراجعة"><ListLayoutCtx.Provider value={true}><PageHeader action={<button type="button">تحديث</button>} /></ListLayoutCtx.Provider></PageTitleProvider>);
    expect(host.querySelector('h2')?.textContent).toBe('سجل المراجعة');
    expect(host.querySelector('button')?.textContent).toBe('تحديث');
  });
  it('بره وضع الليست: العنوان كبير وظاهر (screen-title)', async () => {
    await render(<PageTitleProvider route="الإعدادات"><PageHeader /></PageTitleProvider>);
    expect(host.querySelector('h2.screen-title')?.textContent).toBe('الإعدادات');
  });
  it('مفيش عنوان ولا زرار: مفيش هيدر أصلًا', async () => {
    await render(<PageHeader />);
    expect(host.querySelector('header')).toBeNull();
  });
});
