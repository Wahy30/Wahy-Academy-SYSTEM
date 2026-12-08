// قرار ٧ ديسمبر ٢٠٢٦ (تعديل): المحاسب كان بيفتح `#/billing?tab=requests` فيلاقي العنوان وسطر
// «الطلب المعلق مش دفعة مؤكدة ولا إيراد.» وتحته ولا عدّاد ولا فلتر ولا جدول ولا حالة فاضية — بانل مكسور.
// والمحاسب هو اللي بيسجل الدفعات، فمحتاج يشوف المعلّق عشان مايسجّلش نفس الدفعة تاني.
// القراءة بقت على بوابة واحدة: `billing.read` بنطاق all — نفس `requireScope` في السيرفر و`readBilling`
// في الواجهة. القايمة والعدّادات بتظهر للقراءة، وأزرار التأكيد/الرفض هي اللي بتختفي (`canDecide`).
// المبيعات نطاقها own فبيفضلوا على السطر بس، ومن غير أي نداء لـ`/billing/payment-requests`.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';
import { REQUESTS_REVIEW_NOTE } from '../../modules/billing/ui/parts';
import type { Me } from '../api';
import { visible } from './bidi-text';
const owner: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage'] };
const accountant: Me = { ...owner, user: { ...owner.user, id: 'fictional-accountant', role: 'accountant' }, permissions: ['billing.read', 'billing.recordPayment'] };
const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV', family = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const request = { id, family_id: family, family_name: 'أسرة تجريبية', family_name_state: 'named', amount: 4800, currency: 'USD', paid_at: '2026-11-12T12:00:00.000Z', status: 'pending', created_at: '2026-11-12T12:00:00.000Z', created_by: 'user:fictional-other', reason_code: null, confirmed_payment_id: null, allocations: [{ invoice_id: id, amount: 4800 }] };
const calls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(c => String(c[0]));
describe('طلبات الدفع حسب الصلاحية', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('المحاسب بيشوف القايمة والعدّادات للقراءة، ومن غير أزرار تأكيد أو رفض', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [request], next_cursor: null, total: 1 }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Billing me={accountant} initialTab="requests" />));
    // القايمة نفسها وصلت من نفس المصدر اللي المالك بياخده.
    expect(calls(fetch).filter(u => u.includes('/billing/payment-requests')).length).toBeGreaterThan(0);
    expect(host.querySelector('table[aria-label="طلبات الدفع"]')).not.toBeNull();
    expect(visible(host.textContent)).toContain('أسرة تجريبية');
    // والعدّادات ظاهرة.
    expect(visible(host.textContent)).toContain('إجمالي الطلبات بالفلتر');
    // السطر التوضيحي فاضل بيقول مين بيعتمد ويرفض.
    expect(visible(host.textContent)).toContain(visible(REQUESTS_REVIEW_NOTE));
    // ومفيش أي إجراء اعتماد أو رفض.
    const buttons = Array.from(host.querySelectorAll('button')).map(b => visible(b.textContent));
    expect(buttons).not.toContain('تأكيد');
    expect(buttons).not.toContain('رفض');
    expect(visible(host.textContent)).not.toContain('رفض الطلب');
  });
  it('المالك لسه بيشوف أزرار الاعتماد، والسطر التوضيحي مش بيظهرله', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [request], next_cursor: null, total: 1 }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Billing me={owner} initialTab="requests" />));
    const buttons = Array.from(host.querySelectorAll('button')).map(b => visible(b.textContent));
    expect(buttons).toContain('تأكيد');
    expect(visible(host.textContent)).not.toContain(visible(REQUESTS_REVIEW_NOTE));
  });

  // قرار ٧ ديسمبر ٢٠٢٦: فلتر الحالة كان بيتنسى — `?tab=requests&status=confirmed` بيفتح على «قيد المراجعة».
  // بقى الفلتر جزء من الـroute: الرابط بيفتح على اللي المستخدم شايفه، والفلتر بيكتب في الرابط.
  it('فلتر الحالة بييجي من الرابط وبيكتب فيه', async () => {
    window.location.hash = '#/billing?tab=requests&status=confirmed';
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [], next_cursor: null, total: 0 }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Billing me={accountant} initialTab="requests" initialStatus="confirmed" />));
    const select = host.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('confirmed');
    expect(calls(fetch).some(u => u.includes('/billing/payment-requests') && u.includes('status=confirmed'))).toBe(true);
    // «كل الحالات» بتتكتب status=all عشان الرابط يفضل مطابق للشاشة.
    await act(async () => { select.value = ''; select.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 20)); });
    expect(window.location.hash).toContain('status=all');
    expect(window.location.hash).toContain('tab=requests');
    window.location.hash = '';
  });
});
