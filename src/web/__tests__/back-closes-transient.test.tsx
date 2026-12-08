// 8 ديسمبر 2026 — نفس عيب شاشة المستخدمين في باقي الشاشات: تفاصيل مستند (AdSpend/StaffPayroll)،
// صف دفعة في صفحة الفاتورة، ومحرر نص الإيميل. العقد: كل فتحة = مدخل هيستوري واحد بنفس الرابط،
// والرجوع بيقفل العنصر ويسيب الشاشة مكانها.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { EmailTemplates } from '../../modules/email/ui/EmailTemplates';
import { AdSpend } from '../../modules/billing/ui/AdSpend';
import { StaffPayroll } from '../../modules/billing/ui/StaffPayroll';
import { InvoicePageScreen } from '../../modules/billing/ui/invoice/InvoicePageScreen';
import type { Me, Role } from '../../web/api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

let host: HTMLDivElement, root: Root, pushes: string[], realPush: typeof window.history.pushState;
function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pushes = [];
  realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((state: unknown, title: string, url?: string | URL | null) => { pushes.push(String(url)); return realPush(state as never, title, url); }) as typeof window.history.pushState;
}
const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const button = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text);
afterEach(async () => {
  window.history.pushState = realPush;
  await act(async () => root?.unmount()); host?.remove(); vi.unstubAllGlobals();
});

it('EmailTemplates: الرجوع يقفل محرر النص بدل ما يطلّع من الشاشة', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async () => json({ templates: [{ template_key: 'followup_1', category: 'service', subject: 'الموضوع', body: 'النص' }] })));
  const href = window.location.href;
  await act(async () => root.render(<EmailTemplates />));
  await act(async () => {});
  await act(async () => button('تعديل')!.click());
  expect(host.textContent).toContain('العنوان');
  expect(pushes).toEqual([href]);
  await back();
  expect(host.textContent).not.toContain('العنوان');
  expect(button('تعديل')).toBeTruthy();
  expect(pushes).toEqual([href]);
  expect(window.location.href).toBe(href);
});

const AD_ROW = { id: '01M94QA546MF92V45MQG5HAK97', account_id: '01M94QA546MF92V45MQG5HAK98', account_version: 1, day: '2026-10-14', campaign_key: 'account', currency: 'USD', amount: 12300, kind: 'base', source: 'manual', reason_code: null, observed_at: '2026-10-15T09:00:00.000Z', journal_id: null, posting_date: null, posting_reason: null, account_label: 'ميتا · fake_101' };

it('AdSpend: الرجوع يقفل تفاصيل المستند ويرجّع للقايمة', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const p = new URL(String(input), 'https://fictional.test').pathname;
    if (p.endsWith('/billing/ad-spend/entries')) return json({ entries: [AD_ROW], next_cursor: null });
    if (p.endsWith('/billing/ad-spend/defer-reasons')) return json({ reasons: [] });
    return json({ ...AD_ROW, journal: null, period_locked: false });
  }));
  const href = window.location.href;
  await act(async () => root.render(<AdSpend me={me('owner')} />));
  await act(async () => {});
  await act(async () => button('فتح المستند')!.click());
  await act(async () => {});
  expect(button('فتح المستند')).toBeUndefined();
  expect(pushes).toEqual([href]);
  await back();
  expect(button('فتح المستند')).toBeTruthy();
  expect(pushes).toEqual([href]);
  expect(window.location.href).toBe(href);
});

const PAY_ID = '01ARZ3NDEKTSV4RRFFQ69G5FAX', MEMBER = '01ARZ3NDEKTSV4RRFFQ69G5FAM';
const PAY_ROW = { payroll_id: PAY_ID, version: 1, status: 'draft', staff_member_id: MEMBER, pay_type: 'monthly', member_label: 'عامل تجريبي', department_code: 'ops', department_label: 'الإدارة', category_code: 'staff_salary', currency: 'EGP', amount: 450001, period_start: '2026-11-01', period_end: '2026-11-30', reason_code: null, created_at: '2026-12-01T10:00:00.000Z' };

it('StaffPayroll: الرجوع يقفل بانل التفاصيل ويرجّع للقايمة', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const p = new URL(String(input), 'https://fictional.test').pathname;
    if (p === '/api/billing/staff-payroll') return json({ payrolls: [PAY_ROW], next_cursor: null });
    return json({ ...PAY_ROW, paid_amount: 0, outstanding: 450001, payments: [] });
  }));
  const href = window.location.href;
  await act(async () => root.render(<StaffPayroll me={me('owner')} />));
  await act(async () => {});
  await act(async () => button('التفاصيل')!.click());
  await act(async () => {});
  expect(button('التفاصيل')).toBeUndefined();
  expect(pushes).toEqual([href]);
  await back();
  expect(button('التفاصيل')).toBeTruthy();
  expect(pushes).toEqual([href]);
  expect(window.location.href).toBe(href);
});

const INV = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
const issued = {
  invoice: { id: INV, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 100, total: 900, status: 'partial', document: 'issued', settlement: 'partially_settled' },
  reference: 'INV/2026/00161', family_name: 'أسرة محمد', paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 500,
  lines: [{ subscription_id: 'S1', amount: 1000, discount_amount: 100, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: { record_payment: { visible: true, allowed: true }, preview: { visible: true, allowed: true }, return_to_draft: { visible: true, allowed: false, reason: 'الفاتورة عليها دفعة مسجلة.' }, note: { visible: true, allowed: true }, ledger: { visible: true, allowed: true } },
  balances: { currency: 'USD', balance: null, reserved: null, available: null, max_apply: null },
  payments: [{ id: 'P1', reference: 'PAY/2026/00089', paid_at: '2026-11-10T10:00:00.000Z', amount: 400, currency: 'USD', reversed: false }],
  credit_notes: [], chatter: [], notes: [],
};

it('صفحة الفاتورة: الرجوع يقفل صف الدفعة المفتوح مش الصفحة', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const p = new URL(String(input), 'https://fictional.test').pathname;
    // سجل الدفعة بيقرا لوحده لما الصف يتفتح — بياناته من السيرفر مش من الفاتورة.
    if (p.endsWith('/allocations')) return json({ payment: { id: 'P1', reference: 'PAY/2026/00089', amount: 400, currency: 'USD', paid_at: '2026-11-10T10:00:00.000Z', kind: 'payment', reversed: false }, allocations: [] });
    return json(issued);
  }));
  const href = window.location.href;
  await act(async () => root.render(<InvoicePageScreen me={me('owner')} id={INV} onClose={() => {}} />));
  await act(async () => {});
  const tab = Array.from(host.querySelectorAll<HTMLButtonElement>('.wahy-notebook-tab')).find((b) => b.textContent === 'الدفعات');
  await act(async () => tab!.click());
  const rows = () => host.querySelectorAll('[role="tabpanel"]:not([hidden]) tbody tr').length;
  const before = rows();
  await act(async () => host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) tr.lv-clickable')!.click());
  expect(rows()).toBeGreaterThan(before);
  expect(pushes).toEqual([href]);
  await back();
  expect(rows()).toBe(before);
  expect(pushes).toEqual([href]);
  expect(window.location.href).toBe(href);
});
