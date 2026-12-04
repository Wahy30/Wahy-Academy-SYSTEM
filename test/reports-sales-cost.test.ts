// أحمد (٣٠ نوفمبر ٢٠٢٦): تكلفة المبيعات لـ CAC أوتوماتيك من مرتبات أقسام الاكتساب (التسويق والمبيعات) — من غير إدخال يدوي.
import { beforeAll, expect, it } from 'vitest';
import { createStaffPayroll, cancelStaffPayroll } from '../src/modules/billing/staff-payroll';
import { createStaffMember } from '../src/modules/billing/departments';
import { salesCostByCurrency, salesCostFor } from '../src/modules/reports/decision-route';
import { ctx, admin, resetFamilies } from './support/accounting-review-2';
import { authorize } from '../src/worker/rbac';
import type { Principal } from '../src/contracts/api';
const pctx=(p:Principal=admin,db?:never)=>({...ctx(p,db),auth:authorize(p,'payroll.manage')!});

beforeAll(resetFamilies, 120000);
const member = async (department_code: string) => (await createStaffMember(ctx(admin), { department_code, active: true, user_id: null, teacher_id: null, display_label: 'Fictional ' + department_code })).id;
const pay = async (staff_member_id: string, amount: number, currency = 'USD', period_start = '2026-02-01', period_end = '2026-02-28', pay_type = 'fixed_salary') =>
  createStaffPayroll(pctx(admin), { payroll: { staff_member_id, pay_type, currency, amount, period_start, period_end }, idempotency_key: crypto.randomUUID() });

it.sequential('بيجمع مرتبات التسويق والمبيعات بس في الشهر، والملغي مبيتحسبش، والشهر الفاضي ناقص مش صفر', async () => {
  const sales = await member('sales'), mkt = await member('marketing'), adminStaff = await member('administration');
  expect(await salesCostFor(ctx(admin).db, '2026-02', 'USD')).toBeNull();
  await pay(sales, 50000, 'USD', '2026-02-01', '2026-02-28', 'commission'); await pay(mkt, 30000); await pay(adminStaff, 99999); await pay(await member('sales'), 400000, 'EGP', '2026-02-01', '2026-02-28', 'commission');
  const cancelled = await pay(await member('marketing'), 7777);
  await cancelStaffPayroll(pctx(admin), { payroll_id: cancelled.payroll_id, expected_version: 1, reason_code: 'correction' });
  await pay(sales, 11111, 'USD', '2026-01-01', '2026-01-31', 'commission');
  expect(await salesCostByCurrency(ctx(admin).db, '2026-02')).toEqual({ USD: 80000, EGP: 400000 });
  expect(await salesCostFor(ctx(admin).db, '2026-02', 'USD')).toBe(80000);
  expect(await salesCostFor(ctx(admin).db, '2025-12', 'USD')).toBeNull();
}, 120000);
