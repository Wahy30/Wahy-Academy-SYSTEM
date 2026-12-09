// عيب QA R-58 (٩ ديسمبر ٢٠٢٦): كارت الاستحقاق في `#/payrollOwn` مش لينك (`article.payroll-card` من غير `a`
// و`cursor: auto`)، فالمدرس مش عارف يفتح التفاصيل. الكارت بقى `<a href="#/payrollOwn/<id>">` —
// والراوت نفسه بقى يقرا من `/billing/payroll/mine/<id>` (المدرس مش مسموح له على مسار الإدارة).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Payroll } from '../../modules/billing/ui/Payroll';
import { moneyText } from '../../modules/billing/ui/money';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const teacherId = '01ARZ3NDEKTSV4RRFFQ69G5FAV', id = '01ARZ3NDEKTSV4RRFFQ69G5FAX';
const teacher = { id: teacherId, user_id: 'fake-teacher', name: 'مدرس تجريبي', gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, active: true, updated_at: '2026-01-01T12:00:00.000Z' };
const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const row = { payroll_id: id, version: 2, status: 'confirmed' as const, teacher_id: teacherId, category_code: 'salary', category_label: 'أجور المدرسين', period_start: '2026-01-01', period_end: '2026-01-31', amount: 450001, currency: 'EGP' as const, posting_date: '2026-01-31', paid_amount: 100, outstanding: 450001 - 100 };
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

describe('كارت استحقاق المدرس لينك (R-58)', () => {
  let host: HTMLDivElement, root: Root, fetch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    fetch = vi.fn(async (url: string) => {
      const p = new URL(url, 'https://fictional.test').pathname;
      if (p === '/api/teachers/me') return json({ teacher, availability: [] });
      if (p === '/api/billing/payroll/mine') return json({ rows: [row], next_cursor: null });
      if (p === '/api/billing/payroll/mine/' + id) return json({ row, confirmation_block: null });
      if (p === '/api/billing/payroll/' + id) return json({ row, confirmation_block: null });
      return json({ rows: [], next_cursor: null });
    });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('كارت الاستحقاق في «مرتباتي» بقى لينك لتفاصيل الاستحقاق', async () => {
    await act(async () => root.render(<Payroll me={me('teacher')} mode="own" record={undefined} onOpen={() => {}} onBack={() => {}} />));
    const link = host.querySelector<HTMLAnchorElement>('a[href="#/payrollOwn/' + id + '"]');
    expect(link, 'كارت الاستحقاق لازم يكون لينك').not.toBeNull();
    // الكارت نفسه هو اللينك (مش لينك صغير جوّاه) وبيحمل نفس محتوى الكارت.
    expect(link!.closest('article')?.className).toContain('payroll-card');
    expect(link!.textContent).toContain('مدرس تجريبي');
    expect(link!.textContent).toContain(moneyText(row.amount, 'EGP'));
  });

  it('كارت الإدارة لسه بيستخدم فتح التفاصيل جوه الشاشة (مش لينك)', async () => {
    await act(async () => root.render(<Payroll me={me('admin')} mode="manage" record={undefined} onOpen={() => {}} onBack={() => {}} />));
    expect(host.querySelector('a[href^="#/payrollOwn/"]')).toBeNull();
  });
});
