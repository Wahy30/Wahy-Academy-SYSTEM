// قرار الأب ٧ ديسمبر ٢٠٢٦ (عيب C): المحاسب كان بيفتح `#/billing?tab=requests` فيلاقي العنوان وسطر
// «الطلب المعلق مش دفعة مؤكدة ولا إيراد.» وتحته ولا عدّاد ولا فلتر ولا جدول ولا حالة فاضية — بانل مكسور.
// القايمة للمالك والأدمن بنفس بوابة السيرفر (`listRequests` بيرفض أي دور تاني)، فالدور التاني بياخد سطر واحد
// بيقول مين يقدر يعمل إيه، ومن غير أي نداء لـ`/billing/payment-requests`.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';
import { REQUESTS_REVIEW_NOTE } from '../../modules/billing/ui/parts';
import type { Me } from '../api';
import { visible } from './bidi-text';
const owner: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage'] };
const accountant: Me = { ...owner, user: { ...owner.user, id: 'fictional-accountant', role: 'accountant' }, permissions: ['billing.read', 'billing.recordPayment', 'billing.periodClose'] };
describe('طلبات الدفع حسب الدور', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('المحاسب بياخد سطر واحد بيقول مين يقدر يعتمد، ومفيش جدول ولا نداء للطلبات', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [], next_cursor: null }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Billing me={accountant} initialTab="requests" />));
    // بادئة ثابتة من نص السطر — مش النص كله بالحرف (قاعدة: التست مش مربوط بنص رسالة بالحرف).
    expect(visible(host.textContent)).toContain('قايمة طلبات الدفع للمالك أو الأدمن');
    expect(REQUESTS_REVIEW_NOTE.length).toBeGreaterThan(0);
    // مفيش صفوف ولا فلتر حالة ولا زر اعتماد/رفض.
    expect(host.querySelector('select')).toBeNull();
    expect(visible(host.textContent)).not.toContain('تأكيد');
    expect(visible(host.textContent)).not.toContain('رفض الطلب');
    // ومفيش أي نداء لقايمة الطلبات من حساب مش من المالك/الأدمن.
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('/billing/payment-requests'))).toHaveLength(0);
  });
});
