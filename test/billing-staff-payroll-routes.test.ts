// م229: مسارات مرتبات العاملين عبر HTTP حقيقي (طلب المنسق 3:26:36 م: المسارات الستة تتختبر HTTP مش مستوى خدمة بس). بيانات وهمية، D1 محلي فقط.
import { beforeAll, describe, expect, it } from 'vitest';
import { ctx, admin, resetFamilies } from './support/accounting-review-2';
import { req } from './support/families-harness';
import { createStaffMember } from '../src/modules/billing/departments';

beforeAll(resetFamilies, 120000);
const LABEL = 'Fictional Staff HTTP Label';
const member = async (department = 'marketing') => (await createStaffMember(ctx(admin), { department_code: department, active: true, user_id: null, teacher_id: null, display_label: LABEL })).id;
const facts = (staff_member_id: string, extra: Record<string, unknown> = {}) => ({ staff_member_id, pay_type: 'fixed_salary', currency: 'USD', amount: 1000, period_start: '2026-01-01', period_end: '2026-01-15', ...extra });

describe('staff payroll draft routes over HTTP (payroll.* scope)', () => {
  it.each(['sales', 'marketing', 'coordinator', 'teacher'] as const)('%s cannot reach any staff payroll route', async (role) => {
    expect((await req('GET', '/billing/staff-payroll', role)).status).toBe(403);
    expect((await req('GET', '/billing/staff-members?department=marketing', role)).status).toBe(403);
    expect((await req('POST', '/billing/staff-payroll', role, { payroll: facts('01HZZZZZZZZZZZZZZZZZZZZZZZ'), idempotency_key: crypto.randomUUID() })).status).toBe(403);
  });
  it('admin/owner create, read, revise, cancel and list with filters', async () => {
    const id = await member();
    const created = await req('POST', '/billing/staff-payroll', 'admin', { payroll: facts(id), idempotency_key: crypto.randomUUID() });
    expect(created.status).toBe(201);
    const pid = created.json.payroll_id as string;
    const read = await req('GET', `/billing/staff-payroll/${pid}`, 'owner');
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ payroll_id: pid, status: 'draft', amount: 1000, currency: 'USD' });
    for (const k of ['created_by', 'journal_id', 'category_version_id', 'department_version', 'staff_member_version', 'counts_as_acquisition_cost', 'posting_date', 'id']) expect(read.json[k], k).toBeUndefined();
    const list = await req('GET', '/billing/staff-payroll?month=2026-01&department=marketing', 'admin');
    expect(list.status).toBe(200);
    expect(list.json.payrolls.map((p: { payroll_id: string }) => p.payroll_id)).toContain(pid);
    expect(list.json.payrolls.find((p: { payroll_id: string }) => p.payroll_id === pid).member_label).toBe(LABEL);
    expect(list.json.payrolls.find((p: { payroll_id: string }) => p.payroll_id === pid).created_by).toBeUndefined();
    expect((await req('GET', '/billing/staff-payroll?month=2026-03', 'admin')).json.payrolls).toEqual([]);
    const revised = await req('PATCH', `/billing/staff-payroll/${pid}`, 'admin', { expected_version: 1, payroll: facts(id, { amount: 1400 }) });
    expect(revised.status).toBe(200);
    expect(revised.json).toEqual({ payroll_id: pid, version: 2 });
    expect((await req('POST', `/billing/staff-payroll/${pid}/cancel`, 'owner', { expected_version: 2, reason_code: 'correction' })).status).toBe(200);
    expect((await req('GET', `/billing/staff-payroll/${pid}`, 'admin')).json.status).toBe('cancelled');
  });
  it('staff members list needs a department code and stays owner/admin', async () => {
    const id = await member('marketing');
    const r = await req('GET', '/billing/staff-members?department=marketing', 'admin');
    expect(r.status).toBe(200);
    expect(r.json.members.map((m: { id: string }) => m.id)).toContain(id);
    expect((await req('GET', '/billing/staff-members', 'admin')).status).toBe(400);
  });
  it('rejects bad query fields, bad month, bad limit and stale versions', async () => {
    expect((await req('GET', '/billing/staff-payroll?x=1', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/staff-payroll?month=2026-1', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/staff-payroll?limit=abc', 'admin')).status).toBe(400);
    // سقف الترقيم على السيرفر (5 ديسمبر 2026): 101 بيتقص لـ100 مش بيترفض.
    expect((await req('GET', '/billing/staff-payroll?limit=101', 'admin')).status).toBe(200);
    const id = await member();
    const created = await req('POST', '/billing/staff-payroll', 'admin', { payroll: facts(id), idempotency_key: crypto.randomUUID() });
    expect((await req('PATCH', `/billing/staff-payroll/${created.json.payroll_id}`, 'admin', { expected_version: 9, payroll: facts(id, { amount: 1500 }) })).status).toBe(409);
  });
});
