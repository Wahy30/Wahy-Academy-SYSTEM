// عقد تقرير الفترة بين السيرفر والعميل: السيرفر (payroll-ledger.ts readPayrollByPeriod) بيرجّع لكل تصنيف
// {category_code, recognized_amount, paid_amount, movements[]} والاسم العربي جوّه كل حركة (movements[].category_label).
// الاختبار ده بيثبت إن العميل بيفك الشكل ده بالحرف، وبيفشل فورًا لو أي جانب غيّر شكله.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { payrollPeriodReport } from '../../modules/billing/ui/payroll-client';
import { HttpError, type Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
const me = (role: 'owner' | 'accountant'): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const movement = { journal_id: '01ARZ3NDEKTSV4RRFFQ69G5FAY', payroll_id: '01ARZ3NDEKTSV4RRFFQ69G5FAX', source_type: 'payroll_accrual', source_id: '01ARZ3NDEKTSV4RRFFQ69G5FAX', posting_date: '2026-08-31', currency: 'EGP', category_code: 'teacher_pay', category_version_id: '01ARZ3NDEKTSV4RRFFQ69G5FAZ', category_label: 'أجور المدرسين', period_start: '2026-08-01', period_end: '2026-08-31', teacher_id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', recognized_amount: 50000, paid_amount: 10000 };
const server = { period_start: '2026-08-01', period_end: '2026-08-31', currency: 'EGP', recognized_amount: 50000, paid_amount: 10000, categories: [{ category_code: 'teacher_pay', recognized_amount: 50000, paid_amount: 10000, movements: [movement] }] };
const answer = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const run = (body: unknown) => { vi.stubGlobal('fetch', vi.fn(async () => answer(body))); return payrollPeriodReport(me('owner'), { period_start: '2026-08-01', period_end: '2026-08-31', currency: 'EGP' }, new AbortController().signal); };
afterEach(() => vi.unstubAllGlobals());
describe('تقرير الفترة: عقد السيرفر (movements) مش عقد قديم على العميل', () => {
  it('بيفك شكل السيرفر وبياخد الاسم العربي من الحركة', async () => {
    const r = await run(server);
    expect(r.categories).toEqual([{ category_code: 'teacher_pay', category_label: 'أجور المدرسين', recognized_amount: 50000, paid_amount: 10000 }]);
    expect({ recognized: r.recognized_amount, paid: r.paid_amount, currency: r.currency }).toEqual({ recognized: 50000, paid: 10000, currency: 'EGP' });
  });
  it('المحاسب يقرأه كمان (نفس بوابة PR)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(server)));
    await expect(payrollPeriodReport(me('accountant'), { period_start: '2026-08-01', period_end: '2026-08-31', currency: 'EGP' }, new AbortController().signal)).resolves.toMatchObject({ recognized_amount: 50000 });
  });
  it('لو السيرفر بطّل يبعت movements (أو رجّع label على التصنيف بس) العميل بيرمي بدل ما يعرض صفر', async () => {
    await expect(run({ ...server, categories: [{ category_code: 'teacher_pay', category_label: 'أجور المدرسين', recognized_amount: 50000, paid_amount: 10000 }] })).rejects.toBeInstanceOf(HttpError);
    await expect(run({ ...server, categories: [{ category_code: 'teacher_pay', recognized_amount: 50000, paid_amount: 10000, movements: 'x' }] })).rejects.toBeInstanceOf(HttpError);
  });
});
