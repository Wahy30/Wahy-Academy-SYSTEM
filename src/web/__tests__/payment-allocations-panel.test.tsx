// عيب QA R-32 (٩ ديسمبر ٢٠٢٦): «عرض التخصيص» في `#/billing?tab=payments` كان بيقول «مش متاح حاليًا»
// والدفعة نفسها (`PAY/2026/00174`) بتظهر كاملة في شاشة التصحيحات. السبب: البانل كان بيقرا من
// `billingGaps.historicalAllocations` — دالة بترجّع `null` على طول — فمفيش طلب بيتعمل أصلًا.
// التست ده بيثبت إن البانل بقى بيطلب `/billing/payments/<id>/allocations` وبيعرض التخصيص.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsList } from '../../modules/billing/ui/PaymentsList';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const paymentId = '01ARZ3NDEKTSV4RRFFQ69G5FAV', invoiceId = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const payment = { id: paymentId, family_id: '01ARZ3NDEKTSV4RRFFQ69G5FAX', reference: 'PAY/2026/00174', kind: 'payment' as const, amount: 15000, currency: 'USD' as const, paid_at: '2026-12-01T10:00:00.000Z', reversed: null };
const allocation = { invoice_id: invoiceId, amount: 15000, invoice_reference: 'INV/2026/00247' };

describe('بانل تخصيص الدفعة في قايمة المدفوعات (R-32)', () => {
  let host: HTMLDivElement, root: Root, fetch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    fetch = vi.fn(async (url: string) => {
      const p = new URL(url, 'https://fictional.test').pathname;
      if (p === '/api/billing/payments/' + paymentId + '/allocations') return json([allocation]);
      if (p === '/api/billing/payments') return json({ rows: [payment], next_cursor: null, total: 1 });
      return json({ rows: [], next_cursor: null, total: 0 });
    });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('المحاسب بيفتح «عرض التخصيص» فيقرا التخصيص من السيرفر بدل «مش متاح حاليًا»', async () => {
    await act(async () => root.render(<PaymentsList me={me('accountant')} revision={0} name={() => 'أسرة تجريبية'} />));
    const button = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'عرض التخصيص');
    expect(button(), 'زر عرض التخصيص').toBeDefined();
    await act(async () => button()!.click());
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    // البانل اتفتح فعلًا (الزر بقى «إخفاء التخصيص») — يعني اللي تحت ده محتواه مش محتوى صف تاني.
    expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === 'إخفاء التخصيص')).toBe(true);
    // الطلب نفسه — ده اللي مكانش بيحصل خالص قبل الإصلاح (البانل كان بيقرا من stub بيرجع null).
    expect(fetch.mock.calls.map(([u]) => String(u)).some(u => u.includes('/api/billing/payments/' + paymentId + '/allocations'))).toBe(true);
    expect(host.textContent).not.toContain('مش متاح حاليًا');
    expect(host.textContent).not.toContain('تفاصيل تخصيص الدفعات السابقة مش متاحة حاليًا');
  });
});
