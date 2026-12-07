// م229: مسارات مرتبات العاملين عبر HTTP حقيقي (طلب المنسق 3:26:36 م: المسارات الستة تتختبر HTTP مش مستوى خدمة بس). بيانات وهمية، D1 محلي فقط.
import { env } from 'cloudflare:test';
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
  // QA قبول 7 ديسمبر: شاشة «العاملين» مفتوحة للمحاسب (قراءة بس، قرار المالك 6 ديسمبر) بس السيرفر كان بيرفض الأقسام والدليل.
  it('accountant reads departments and the staff directory, and still cannot write', async () => {
    const id = await member('marketing');
    // حساب محاسب حقيقي في users (زي الإنتاج: role قديم + role_key=accountant) عشان فحص الـactor في الدفتر.
    await env.DB.prepare("INSERT OR REPLACE INTO users (id, name, username, email, password_hash, role, role_key, active, created_at, updated_at) VALUES ('u_accountant', 'Fake accountant', 'u_accountant', 'u_accountant@example.test', 'x', 'coordinator', 'accountant', 1, ?1, ?1)").bind(new Date().toISOString()).run();
    const deps = await req('GET', '/billing/departments', 'accountant');
    expect(deps.status).toBe(200);
    expect(deps.json.departments.map((d: { code: string }) => d.code)).toContain('marketing');
    const list = await req('GET', '/billing/staff-members?department=marketing', 'accountant');
    expect(list.status).toBe(200);
    expect(list.json.members.map((m: { id: string }) => m.id)).toContain(id);
    expect((await req('POST', '/billing/staff-members', 'accountant', { user_id: null, teacher_id: null, department_code: 'marketing', display_label: 'Fictional Acct', active: true })).status).toBe(403);
    expect((await req('PATCH', `/billing/staff-members/${id}`, 'accountant', { expected_version: 1, job_title: 'x', active: true })).status).toBe(403);
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect((await req('GET', '/billing/departments', role)).status).toBe(403);
  });
  // QA 5 ديسمبر (P1): «إنشاء عامل» من الشاشة كان بيرجع 403 not_permitted للمالك.
  // السبب: راوت الـPOST كان بيبني سياق payroll.manage والخدمة بتفوّض على ledgerAuth اللي بيطلب سياق
  // billing.recordPayment، فالطلب كان بيتمسك في requireScope قبل أي فحص دور. التست ده بيمشي على HTTP حقيقي
  // (مش مستوى الخدمة) عشان يمسك الراوت نفسه لو رجع للغلط.
  it('owner and admin create and revise a staff member over HTTP; other roles are refused', async () => {
    const body = { user_id: null, teacher_id: null, department_code: 'marketing', display_label: 'Fictional HTTP Staff', job_title: 'Fictional Role', phone: '01000000001', hire_date: null, active: true };
    // السيرفر بيطلب user_id/teacher_id صريحين — الفورم بيبعتهم null (عامل مش مربوط).
    expect((await req('POST', '/billing/staff-members', 'owner', { ...body, user_id: undefined, teacher_id: undefined })).status).toBe(400);
    const created = await req('POST', '/billing/staff-members', 'owner', body);
    expect(created.status).toBe(201);
    const id = created.json.id as string;
    expect(created.json.version).toBe(1);
    expect((await req('GET', '/billing/staff-members?department=marketing', 'owner')).json.members.map((m: { id: string }) => m.id)).toContain(id);
    const revised = await req('PATCH', `/billing/staff-members/${id}`, 'admin', { expected_version: 1, job_title: 'Fictional Role 2', active: true });
    expect(revised.status).toBe(200);
    expect(revised.json).toEqual({ id, version: 2 });
    // مسودة مرتبات على العامل الجديد بتشتغل (الرابط بين الشاشتين)
    expect((await req('POST', '/billing/staff-payroll', 'admin', { payroll: facts(id), idempotency_key: crypto.randomUUID() })).status).toBe(201);
    for (const role of ['sales', 'coordinator', 'teacher'] as const) {
      expect((await req('POST', '/billing/staff-members', role, body)).status).toBe(403);
      expect((await req('PATCH', `/billing/staff-members/${id}`, role, { expected_version: 2, job_title: 'x', active: true })).status).toBe(403);
    }
  });
  it('rejects bad query fields, bad month, bad limit and stale versions', async () => {
    expect((await req('GET', '/billing/staff-payroll?x=1', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/staff-payroll?month=2026-1', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/staff-payroll?limit=abc', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/staff-payroll?limit=101', 'admin')).status).toBe(400);
    const id = await member();
    const created = await req('POST', '/billing/staff-payroll', 'admin', { payroll: facts(id), idempotency_key: crypto.randomUUID() });
    expect((await req('PATCH', `/billing/staff-payroll/${created.json.payroll_id}`, 'admin', { expected_version: 9, payroll: facts(id, { amount: 1500 }) })).status).toBe(409);
  });
});
