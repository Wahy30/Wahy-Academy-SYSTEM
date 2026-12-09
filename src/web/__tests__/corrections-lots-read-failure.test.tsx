// ٩ ديسمبر ٢٠٢٦ (أحمد ٣:٠٧ ص): قراءة أرصدة الدائنة كانت بتقع على `setLots([])` فالفشل كان بيبان
// «مفيش أرصدة دائنة» والاختيار يتقفل من غير سبب. التست بيثبت إن الشاشة بتقول إنها مش قادرة تقرا.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { Corrections } from '../../modules/billing/ui/Corrections';
import { READ_OFFLINE_TEXT } from '../../shared/error-text';
const me: Me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage', 'families.read', 'account.self'] };
const PAY = '01J00000000000000000000001', INV = '01J00000000000000000000009', FAM = '01J00000000000000000000008', ALLOC = '01J00000000000000000000007';
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
describe('refund credit-lots read failure', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes('/allocations')) return json({ payment: { id: PAY, family_id: FAM, amount: 12000, currency: 'USD', paid_at: '2026-11-30T10:00:00.000Z', kind: 'payment', reversed: false, refunded: 0 }, allocations: [{ id: ALLOC, invoice_id: INV, amount: 12000 }] });
      if (url.includes('/billing/families/' + FAM + '/credit')) return json({ error: { code: 'internal', message: 'FICTIONAL_PRIVATE' } }, 500);
      if (url.includes('/billing/refund-setup')) return json({ enabled: true, requesters: [{ id: 'fictional-admin', name: 'إدارة تجريبية', role: 'admin' }], pending: [] });
      if (url.includes('/billing/overdue')) return json({ currency: 'USD', grace_days: 3, cutoff: '2026-11-27', invoices: [] });
      return json({ families: [], teachers: [], rows: [], next_cursor: null });
    }));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const setValue = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const button = (sec: Element, text: string) => Array.from(sec.querySelectorAll('button')).find((b) => b.textContent === text)!;
  it('says it could not read the credit lots instead of showing an empty list', async () => {
    await act(async () => root.render(<Corrections me={me} />));
    const sec = host.querySelector('[aria-labelledby="refund-h"]')!;
    await act(async () => setValue(sec.querySelector<HTMLInputElement>('input[placeholder="PAY/2026/00001"]')!, PAY));
    await act(async () => button(sec, 'هات بيانات الدفعة').click());
    expect(sec.textContent).toContain(READ_OFFLINE_TEXT);
  });
});
