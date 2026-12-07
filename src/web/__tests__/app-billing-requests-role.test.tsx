// قرار الأب ٧ ديسمبر ٢٠٢٦: صلاحية التاب تتفحص على نفس الطريق اللي المستخدم بيمشي عليه (App)،
// مش بتركيب Billing على طول — التيست القديم كان بيمرّ وهو مش ماشي على طريق الشل.
// المحاسب بيفتح `#/billing?tab=requests` من الشل وياخد سطر واحد بيقول مين يقدر يعتمد،
// والمالك بيشوف الجدول — والسيرفر مش بيتنده بقايمة الطلبات من حساب مش من حقه.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { visible } from './bidi-text';

const makeMe = (role: Role, id: string): Me => ({ user: { id, name: 'مستخدم تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const request = { id, family_id: '01ARZ3NDEKTSV4RRFFQ69G5FAW', family_name: 'أسرة تجريبية', family_name_state: null, amount: 4800, currency: 'USD', paid_at: '2026-11-12T12:00:00.000Z', created_at: '2026-11-12T12:00:00.000Z', status: 'pending', created_by: 'user:fictional-other', reason_code: null, confirmed_payment_id: null, confirmed_payment_reference: null, allocations: [{ invoice_id: id, amount: 4800 }] };
const rows = (body: unknown) => response(body);

describe('طلبات الدفع عن طريق الشل', () => {
  let root: Root, host: HTMLDivElement, current: Me;
  let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url === '/api/auth/me') return response(current);
      if (url === '/api/auth/logout') return response({});
      if (url.startsWith('/api/settings/labels/')) return response({ labels: [] });
      if (url.includes('/billing/payment-requests')) return rows({ rows: [request], total: 1, next_cursor: null });
      if (url.includes('/billing/')) return rows({ rows: [], next_cursor: null });
      return response({ error: { code: 'not_found' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/#/billing?tab=requests');
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
  // الشاشات lazy: لازم كام دورة حدث قبل ما الـSuspense يحل.
  const settle = async (done: () => boolean) => { for (let i = 0; i < 40 && !done(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); }); };
  const calls = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('/billing/payment-requests')).length;

  it('المحاسب: بيقرأ قايمة الطلبات من غير أي إجراء اعتماد أو رفض', async () => {
    await import('../../modules/billing/ui/Billing'); // الشاشة lazy: تحميلها الأول بيخلي الـSuspense يحل في نفس الدورة
    current = makeMe('accountant', 'fictional-accountant');
    await act(async () => root.render(<App />));
    await settle(() => visible(host.textContent).includes('حالة طلب الدفع'));
    const text = visible(host.textContent);
    // الأساس (e910a2a): المحاسب بيقرأ القايمة — وده اللي `tabAccess: accountant: 'read'` بيوصفه.
    expect(text).toContain('حالة طلب الدفع');
    expect(text).toContain('الاعتماد والرفض بيتعملوا من حساب مالك أو أدمن');
    expect(text).not.toContain('الصفحة مش متاحة لحسابك');
    // مفيش أي إجراء اعتماد أو رفض، والنداء للقايمة بيحصل (قراءة).
    const buttons = [...host.querySelectorAll('button')].map((b) => visible(b.textContent));
    expect(buttons).not.toContain('تأكيد');
    expect(buttons).not.toContain('رفض');
    expect(calls()).toBeGreaterThan(0);
    // م٢: اسم التاب في الشريط من جدول المسارات — الشاشة مابتمررش اسم تاب خلاص.
    expect(visible(host.querySelector('.cp-crumbs')?.textContent)).toContain('مراجعة طلبات الدفع');
  });

  it('المالك: نفس الرابط بيقرأ قايمة الطلبات من السيرفر ومن غير سطر القراءة فقط', async () => {
    await import('../../modules/billing/ui/Billing');
    current = makeMe('owner', 'fictional-owner');
    await act(async () => root.render(<App />));
    await settle(() => calls() > 0);
    expect(calls()).toBeGreaterThan(0);
    expect(visible(host.textContent)).not.toContain('قايمة طلبات الدفع للمالك أو الأدمن');
  });
});
