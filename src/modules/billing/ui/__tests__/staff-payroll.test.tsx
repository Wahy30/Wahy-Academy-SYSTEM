// شاشة مرتبات العاملين (م230/F4): المالك بيعمل كل حاجة، الأدمن بيسجّل صرف بس ويشوف الاعتماد/العكس معطّل
// بسبب مكتوب باسم المالك، والمحاسب بيقرأ ومفيش قدامه أي زرار إجراء خالص.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffPayroll } from '../StaffPayroll';
import type { Me, Role } from '../../../../web/api';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
const id = '01ARZ3NDEKTSV4RRFFQ69G5FAX', member = '01ARZ3NDEKTSV4RRFFQ69G5FAM', journal = '01ARZ3NDEKTSV4RRFFQ69G5FAY', pay = '01ARZ3NDEKTSV4RRFFQ69G5FAP';
const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const base = { payroll_id: id, version: 1, status: 'draft' as const, staff_member_id: member, pay_type: 'monthly', member_label: 'عامل تجريبي', department_code: 'ops', department_label: 'الإدارة', category_code: 'staff_salary', currency: 'EGP' as const, amount: 450001, period_start: '2026-11-01', period_end: '2026-11-30', reason_code: null, created_at: '2026-12-01T10:00:00.000Z' };
const response = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
describe('مرتبات العاملين: البوابات والأزرار', () => {
  let host: HTMLDivElement, root: Root, confirmed: boolean, transport: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
  const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
  const button = (s: string) => buttons().find((b) => b.textContent === s);
  const texts = () => buttons().map((b) => b.textContent);
  async function click(s: string) { const b = button(s); expect(b, s).toBeDefined(); await act(async () => b!.click()); }
  async function render(actor: Me) { await act(async () => root.render(<StaffPayroll me={actor} />)); }
  async function openDetail() { await click('التفاصيل'); }
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); confirmed = false;
    transport = vi.fn(async (url: string, init?: RequestInit) => {
      const p = new URL(url, 'https://fictional.test').pathname;
      const row = confirmed ? { ...base, version: 2, status: 'confirmed', posting_date: '2026-11-30' } : base;
      if (init?.method === 'POST') {
        if (p.endsWith('/confirm')) { confirmed = true; return response({ payroll_id: id, version: 2, journal_id: journal }); }
        if (p.endsWith('/void')) return response({ payroll_id: id, version: 3, journal_id: journal });
        if (p.endsWith('/payments')) return response({ staff_payroll_payment_id: pay });
      }
      if (p === '/api/billing/staff-payroll') return response({ payrolls: [row], next_cursor: null });
      if (p === '/api/billing/staff-payroll/' + id) return response({ ...row, paid_amount: confirmed ? 10000 : 0, outstanding: confirmed ? 440001 : 0, payments: confirmed ? [{ payment_id: pay, currency: 'EGP', amount: 10000, payment_date: '2026-11-30', created_at: '2026-12-01T10:00:00.000Z' }] : [] });
      return response({ error: { code: 'not_found' } }, 404);
    });
    vi.stubGlobal('fetch', transport); vi.stubGlobal('crypto', { randomUUID: vi.fn(() => '00000000-0000-4000-8000-000000000001') });
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('المالك: مراجعة ثم اعتماد، والطلب بيتبعت بالـversion الصح', async () => {
    await render(me('owner')); await openDetail();
    expect(button('مراجعة الاعتماد')).toBeDefined();
    await click('مراجعة الاعتماد'); await click('اعتماد الاستحقاق');
    const call = transport.mock.calls.find(([u, i]) => String(u).endsWith('/confirm') && i?.method === 'POST');
    expect(call, 'confirm POST').toBeDefined();
    expect(JSON.parse(String(call![1]!.body))).toEqual({ payroll_id: id, expected_version: 1 });
  });
  it('الأدمن: زرار الاعتماد معطّل وسبب مكتوب باسم المالك، والصرف شغّال', async () => {
    confirmed = true; await render(me('admin')); await openDetail();
    const settle = button('عكس الاعتماد');
    expect(settle, 'عكس الاعتماد').toBeDefined();
    expect(settle!.disabled).toBe(true);
    expect(host.textContent).toContain('مسموحين للمالك فقط');
    expect(settle!.getAttribute('aria-describedby')).toBe('staff-payroll-settle-reason');
    // الصرف للمالك والأدمن (Gate PP)
    const amount = host.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(amount, '100.00'); amount.dispatchEvent(new Event('input', { bubbles: true })); });
    await click('تسجيل الصرف');
    const call = transport.mock.calls.find(([u, i]) => String(u).endsWith('/payments') && i?.method === 'POST');
    expect(call, 'payment POST').toBeDefined();
    expect(JSON.parse(String(call![1]!.body))).toMatchObject({ payroll_id: id, currency: 'EGP', amount: 10000, idempotency_key: '00000000-0000-4000-8000-000000000001' });
  });
  it('المحاسب: بيقرأ التفاصيل ومفيش أي زرار إجراء في الشاشة', async () => {
    confirmed = true; await render(me('accountant')); await openDetail();
    expect(host.textContent).toContain('عامل تجريبي');
    // القسم باسمه العربي في التفاصيل، مش الكود
    expect(host.textContent).toContain('الإدارة');
    expect(host.textContent).not.toContain('ops');
    expect(texts()).not.toContain('اعتماد الاستحقاق');
    expect(texts()).not.toContain('عكس الاعتماد');
    expect(texts()).not.toContain('مراجعة عكس الاعتماد');
    expect(texts()).not.toContain('تسجيل الصرف');
    expect(host.textContent).toContain('القراءة فقط');
  });
});
