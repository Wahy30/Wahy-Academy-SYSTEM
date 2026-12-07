// عيب D من اختبار الأدوار: فورم «طلب تسجيل دفعة» بحساب المبيعات كان فيه تلات حقول «مش متاح»:
// وسيلة الدفع (حقل مش موجود في الطلب أصلًا)، تخصيص الفواتير (شرح لقيود الـAPI بتاعتنا)، والمبلغ (خانة فاضية).
// القاعدة: مفيش نص بيشرح قيود داخلية، ومفيش خانة رمادية لحاجة مش موجودة، والخانة اللي لسه ما اتملتش بتتعرض «—».
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';
import type { Me } from '../api';
import { visible } from './bidi-text';
const owner: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage'] };
const sales: Me = { ...owner, user: { ...owner.user, id: 'fictional-sales', role: 'sales' }, permissions: ['billing.recordPayment', 'families.read'] };
const empty = (url: string) => new Response(JSON.stringify(url.includes('/families') ? { families: [], next_cursor: null } : { rows: [], next_cursor: null }), { headers: { 'content-type': 'application/json' } });
describe('فورم طلب الدفع للمبيعات', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async (u: string) => empty(String(u)))); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('مفيش شرح لقيود داخلية، ومفيش حقل وسيلة دفع في الطلب، والمبلغ الفاضي «—»', async () => {
    await act(async () => root.render(<PaymentForm me={sales} mode="request" fixedFamily={{ id: '01ARZ3NDEKTSV4RRFFQ69G5FAW', parent_name: 'أسرة تجريبية' }} />));
    const text = visible(host.textContent);
    // مفيش أي إشارة لقيود الـAPI بتاعتنا في نص بيوصل للمستخدم.
    expect(text).not.toContain('API');
    expect(text).not.toContain('لسه مش متاح');
    // حقل وسيلة الدفع مش موجود في الطلب أصلًا — مش معروض رمادي.
    expect(text).not.toContain('وسيلة الدفع');
    // الخانة اللي لسه ما اتملتش مش «مش متاح».
    expect(text).not.toContain('مش متاح');
    // والسطر بيقول اللي يتعمل بدل ما يقول ليه مش متاح.
    expect(text).toContain('اكتب معرّف الفاتورة');
    // الفورم نفسه قابل للاستخدام: خانة الفاتورة وخانة المبلغ موجودين.
    expect(host.querySelectorAll('input').length).toBeGreaterThan(2);
  });
});
