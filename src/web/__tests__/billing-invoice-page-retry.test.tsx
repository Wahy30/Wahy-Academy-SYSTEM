// زرار إعادة المحاولة في راوت الفاتورة نفسه (#/billing/<id> → Billing → InvoicePageScreen).
// التيست بيرندر الراوت، مش الكومبوننت لوحده: ٠٥٤ حطّ الزرار في OpenInvoice، والراوت بيرندر InvoicePageScreen.
/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
const INV = '01M9399V1FEQYT3MJ1AMK7DGQA';
const me = { user: { id: 'u_owner', name: 'المالك', username: 'o', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'billing.voidInvoice', 'billing.notify'], access: {} } as never;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });
const settle = async (n = 10) => { await act(async () => { for (let i = 0; i < n; i += 1) await Promise.resolve(); }); };

it('صفحة الفاتورة: لما الطلب يفشل بيطلع زرار إعادة محاولة بيبعت الطلب تاني', { timeout: 20000 }, async () => {
  let pageCalls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (u.includes('/billing/invoices/' + INV + '/page')) { pageCalls += 1; return json({ error: { code: 'internal', message: 'boom' } }, 500); }
    return json({ rows: [], events: [], next_cursor: null, total: 0, families: [], sources: [] });
  }));
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root!.render(<Billing me={me} initialInvoiceId={INV} onOpenInvoice={() => {}} />));
  await settle();
  expect(pageCalls).toBe(1);
  const retry = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'تحديث البيانات');
  expect(retry, host.textContent?.slice(0, 300)).toBeDefined();
  await act(async () => { retry!.click(); });
  await settle();
  expect(pageCalls).toBe(2);
  expect(host.textContent).toContain('ابعت للمالك رقم الفاتورة');
});
