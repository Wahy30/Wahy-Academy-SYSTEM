// ٩ ديسمبر ٢٠٢٦: الكود القصير لازم يظهر للموظف في المكانين اللي بيستخدمه فيهم —
// إشعار اللي اعتمد (الكود اللي هيبعته) وقايمة الموافقات المستنية (الكود اللي هيكتبه). بيانات وهمية.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { Corrections } from '../../modules/billing/ui/Corrections';

const me: Me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage', 'families.read', 'account.self'] };
const PAY = '01J00000000000000000000001', INV = '01J00000000000000000000009', FAM = '01J00000000000000000000008', ALLOC = '01J00000000000000000000007';
const PENDING = '01J00000000000000000000002', PENDING_CODE = 'AB2C3D4E', ISSUED_CODE = 'K7M9P2QX';
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

describe('refund approval short code is visible where the employee uses it', () => {
  let host: HTMLDivElement, root: Root, fetch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    fetch = vi.fn(async (u: string, i?: RequestInit) => {
      const url = String(u);
      if (url.includes('/billing/refund-approvals') && i?.method === 'POST') return json({ approval_id: PENDING, code: ISSUED_CODE });
      if (url.includes('/allocations')) return json({ payment: { id: PAY, family_id: FAM, amount: 1000, currency: 'USD', paid_at: '2026-11-30T10:00:00.000Z', kind: 'payment', reversed: false, refunded: 0 }, allocations: [{ id: ALLOC, invoice_id: INV, amount: 1000 }] });
      if (url.includes('/billing/families/' + FAM + '/credit')) return json({ family_id: FAM, currency: 'USD', balance: 0, lots: [] });
      if (url.includes('/billing/refund-setup')) return json({ enabled: true, requesters: [{ id: 'fictional-admin', name: 'إدارة تجريبية', role: 'admin' }], pending: [{ id: PENDING, payment_id: PAY, amount: 1000, currency: 'USD', reason_code: 'service_cancelled', created_at: '2026-12-09T10:00:00.000Z', code: PENDING_CODE, approved_by: 'إدارة تجريبية' }] });
      if (url.includes('/billing/overdue')) return json({ currency: 'USD', grace_days: 3, cutoff: '2026-11-27', invoices: [] });
      return json({ families: [], teachers: [], rows: [], next_cursor: null });
    });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const setValue = (el: HTMLInputElement | HTMLSelectElement, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
  const buttons = (sec: Element, text: string) => Array.from(sec.querySelectorAll('button')).filter((b) => b.textContent === text);
  const posted = (part: string) => fetch.mock.calls.filter(([u, i]) => String(u).includes(part) && (i as RequestInit | undefined)?.method === 'POST').map(([, i]) => JSON.parse(String((i as RequestInit).body)));

  it('shows the pending approval code in the picker, and the server code in the approval notice instead of the UUID', async () => {
    await act(async () => root.render(<Corrections me={me} />));
    const sec = host.querySelector('[aria-labelledby="refund-h"]')!;
    // القايمة المستنية: كود الموافقة المعلّقة ظاهر جنب بياناتها.
    const pick = Array.from(sec.querySelectorAll<HTMLSelectElement>('select')).find((s) => Array.from(s.options).some((o) => o.value === PENDING))!;
    expect(Array.from(pick.options).find((o) => o.value === PENDING)!.textContent).toContain(PENDING_CODE);
    // الاعتماد: الإشعار بيعرض كود السيرفر، مش الـUUID اللي اتبعت في الطلب.
    await act(async () => setValue(sec.querySelector<HTMLInputElement>('input[placeholder="PAY/2026/00001"]')!, PAY));
    await act(async () => buttons(sec, 'هات بيانات الدفعة')[0]!.click());
    await act(async () => buttons(sec, 'إعادة ضبط الموافقة')[0]!.click());
    const selects = sec.querySelectorAll<HTMLSelectElement>('select');
    await act(async () => setValue(sec.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!, '10'));
    await act(async () => setValue(selects[2]!, 'fictional-admin'));
    await act(async () => buttons(sec, 'وافق على المرتجع')[0]!.click());
    const sent = posted('/billing/refund-approvals')[0]!;
    expect(sent.idempotency_key).not.toBe(ISSUED_CODE);
    expect(sec.textContent).toContain(ISSUED_CODE);
    expect(sec.textContent).not.toContain(sent.idempotency_key);
  });
});
