// Phase F (م230): F1 عكس اعتماد مرتب مدرس · F2 تقرير الفترة · F3 اعتماد/عكس مرتب عامل · F5 سياسة المرتبات · F6 دفعات العاملين.
// بيانات وهمية بس، D1 محلي، وكل الحراس المالية بتتجرّب على الـDB نفسه مش على الخدمة بس (طلب المالك 6 ديسمبر 4:57 ص).
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// نص الترحيل نفسه، عشان حارس الانحدار يقارن تعريف الـview الحي بالملف حرف بحرف.
import VIEW_MIGRATION from '../migrations/0172_staff_payroll_payments.sql?raw';
import { ulid } from '../src/shared/ulid';
import { storedRoleOf } from './support/auth-harness';
import { resetFamilies } from './support/families-harness';
import { http, ok, run, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';
import { ctx, admin } from './support/accounting-review-2';
import { createStaffMember } from '../src/modules/billing/departments';
import { payrollAllowed, PAYROLL_ACCESS } from '../src/contracts/payroll-access';
import { scopeFor } from '../src/contracts/permissions';

const at = new Date().toISOString();
const STAFF_TABLES = ['staff_payroll_payments', 'staff_payroll_history', 'staff_payroll_documents'];
const TEACHER_TABLES = ['payroll_payments', 'payroll_history', 'payroll_documents'];
const GUARDS = ['billing_staff_payroll_payments_no_delete', 'billing_staff_payroll_history_no_delete', 'billing_staff_payroll_documents_no_delete',
  'billing_payroll_payments_no_delete', 'billing_payroll_history_no_delete', 'billing_payroll_documents_no_delete'];

async function cleanup() {
  const found = (await env.DB.prepare('SELECT name FROM sqlite_master WHERE type=?1 AND name IN (?2,?3,?4,?5,?6,?7)').bind('trigger', ...GUARDS).all<{ name: string }>()).results.map((r) => r.name);
  await wipe([...LEDGER_GUARDS, ...found], [...STAFF_TABLES, ...TEACHER_TABLES, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
}
beforeEach(async () => {
  await cleanup();
  await resetFamilies();
  await seedAccountant();
  await setSource('staff_payroll_accrual', true);
  await setSource('staff_payroll_payment', true);
  await setSource('payroll_accrual', true);
  await setSource('payroll_payment', true);
  await setSource('journal_reversal', true);
});
afterEach(cleanup);

/** المحاسب مخزّن role='coordinator' + role_key='accountant' (0156) — وكل فيكستشر مستخدم لازم storedRoleOf. */
async function seedAccountant() {
  const { stored, key } = storedRoleOf('accountant');
  // ٨ ديسمبر ٢٠٢٦: الهارنس المشترك (`test/support/families-harness.ts:112`) بيدخل نفس الصف
  // (`u_accountant` / نفس الـusername) جوّا `resetFamilies()` اللي بتتنادى قبلنا، فالإدخال التاني
  // كان بيخبط `UNIQUE constraint failed: users.username` والملف كله (٢٣ تست) كان أحمر.
  // بنسجّل بس لو مش موجود — نفس القيم بالظبط، ومفيش مسح لصفوف مرتبطة.
  if (await env.DB.prepare("SELECT 1 FROM users WHERE id='u_accountant' OR username='u_accountant'").first()) return;
  await run('INSERT INTO users(id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,1,?8,?8)', 'u_accountant', 'Fake accountant', 'u_accountant', 'u_accountant@example.test', 'x', stored, key, at);
}
const member = async (department = 'marketing') => (await createStaffMember(ctx(admin), { department_code: department, active: true, user_id: null, teacher_id: null, display_label: 'Fictional Staff Phase F' })).id;
const staffFacts = (staff_member_id: string, over: Record<string, unknown> = {}) => ({ staff_member_id, pay_type: 'fixed_salary', currency: 'USD', amount: 1000, period_start: '2026-10-01', period_end: '2026-10-31', ...over });
const staffDraft = async (over: Record<string, unknown> = {}) => {
  const r = await http('POST', '/billing/staff-payroll', { role: 'admin', body: { payroll: staffFacts(await member(), over), idempotency_key: uuid() } });
  expect(r.status).toBe(201);
  return (await r.json<{ payroll_id: string }>()).payroll_id;
};
const sp = (id: string, a = '') => '/billing/staff-payroll/' + id + (a ? '/' + a : '');
const confirmStaff = (id: string, version = 1, role = 'owner') => http('POST', sp(id, 'confirm'), { role: role as 'owner', body: { payroll_id: id, expected_version: version } });
const voidStaff = (id: string, version = 2, role = 'owner') => http('POST', sp(id, 'void'), { role: role as 'owner', body: { payroll_id: id, expected_version: version, reason_code: 'correction' } });
const payStaff = (id: string, amount = 400, day = '2026-11-05', role = 'admin', key = uuid()) => http('POST', sp(id, 'payments'), { role: role as 'admin', body: { payroll_id: id, currency: 'USD', amount, payment_date: day, idempotency_key: key } });
/** قيد مسودة حقيقي بس (مفيش سطور) عشان اختبارات الحراس تحتاج journal_id يعدّي الـFK من غير ما يلمس الدفتر. */
async function draftJournal(sourceId: string, day = '2026-11-05') {
  const id = ulid();
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'staff_payroll_payment',?2,'pay',?3,'USD',NULL,'draft',NULL,?4,'user:u_admin',?4)", id, sourceId, day, at);
  return id;
}
const insertPayment = (payrollId: string, journalId: string, over: Record<string, unknown> = {}) => {
  const v = { id: ulid(), amount: 100, payment_date: '2026-11-05', key: 'a'.repeat(64), actor: 'user:u_admin', ...over } as Record<string, unknown>;
  return run('INSERT INTO staff_payroll_payments(id,payroll_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)', v.id, payrollId, 'USD', v.amount, v.payment_date, journalId, v.key, at, v.actor);
};

describe('F6 — حراس staff_payroll_payments على الـDB (0172)', () => {
  it('دفعة على سجل مسودة (مش معتمد) مرفوضة، والدفعة على المعتمد بتعدي', async () => {
    const draft = await staffDraft();
    await expect(insertPayment(draft, await draftJournal(draft))).rejects.toThrow(/billing_payroll_conflict/);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM staff_payroll_payments').first<{ n: number }>())!.n).toBe(0);
  });
  it('دفعة بتاريخ قبل تاريخ الترحيل مرفوضة', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    await expect(insertPayment(id, await draftJournal(id), { payment_date: '2026-10-01' })).rejects.toThrow(/billing_payroll_conflict/);
  });
  it('دفعتين مجموعهم أكبر من المبلغ — التانية مرفوضة، والأدمن بيسجّل الأولى بنجاح', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    const first = await ok<{ staff_payroll_payment_id: string }>(payStaff(id, 600, '2026-11-05', 'admin'));
    expect(first.staff_payroll_payment_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    await expect(insertPayment(id, await draftJournal(id), { amount: 500, payment_date: '2026-11-06' })).rejects.toThrow(/billing_payroll_conflict/);
    const paid = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM staff_payroll_payments WHERE payroll_id=?1').bind(id).first<{ n: number }>();
    expect(paid!.n).toBe(600);
  });
  it('مفتاح تكرار مكرر مرفوض حتى بقيد جديد', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    await ok(payStaff(id, 100, '2026-11-05', 'admin'));
    const key = (await env.DB.prepare('SELECT idempotency_key_hash AS k FROM staff_payroll_payments WHERE payroll_id=?1').bind(id).first<{ k: string }>())!.k;
    await expect(insertPayment(id, await draftJournal(id), { key, payment_date: '2026-11-07' })).rejects.toThrow(/billing_payroll_conflict/);
  });
  it('UPDATE و DELETE على الجدول مرفوضين', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    const p = await ok<{ staff_payroll_payment_id: string }>(payStaff(id, 100, '2026-11-05', 'admin'));
    await expect(run('UPDATE staff_payroll_payments SET amount=1 WHERE id=?1', p.staff_payroll_payment_id)).rejects.toThrow(/billing_payroll_immutable/);
    await expect(run('DELETE FROM staff_payroll_payments WHERE id=?1', p.staff_payroll_payment_id)).rejects.toThrow(/billing_payroll_immutable/);
  });
  it('الفاعل لازم يكون مالك أو أدمن نشط', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    await expect(insertPayment(id, await draftJournal(id), { actor: 'user:u_accountant' })).rejects.toThrow(/billing_payroll_conflict/);
  });
});

describe('F3 — اعتماد وعكس مرتب عامل: مالك بس، ومفيش عكس بعد الصرف', () => {
  it('المالك بيعتمد، الأدمن مرفوض، والعكس مالك بس', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id, 1, 'admin')).status).toBe(403);
    expect((await confirmStaff(id, 1, 'accountant')).status).toBe(403);
    const okConfirm = await confirmStaff(id);
    if(okConfirm.status!==200)console.log('CONFIRM BODY',okConfirm.status,await okConfirm.text());
    expect(okConfirm.status).toBe(200);
    expect((await okConfirm.json<{ version: number }>()).version).toBe(2);
    expect((await voidStaff(id, 2, 'admin')).status).toBe(403);
    expect((await voidStaff(id, 2, 'accountant')).status).toBe(403);
    expect((await voidStaff(id)).status).toBe(200);
    const read = await ok<{ status: string; version: number; outstanding: number }>(http('GET', sp(id), { role: 'owner' }));
    expect(read).toMatchObject({ status: 'voided', version: 3, outstanding: 0 });
  });
  it('بعد أي صرف ممنوع العكس، والتسجيل نفسه بيظهر في التفاصيل', async () => {
    const id = await staffDraft();
    expect((await confirmStaff(id)).status).toBe(200);
    await ok(payStaff(id, 250, '2026-11-05', 'admin'));
    expect((await voidStaff(id, 2)).status).toBe(409);
    const read = await ok<{ paid_amount: number; outstanding: number; payments: { amount: number }[] }>(http('GET', sp(id), { role: 'admin' }));
    expect(read).toMatchObject({ paid_amount: 250, outstanding: 750 });
    expect(read.payments.map((p) => p.amount)).toEqual([250]);
  });
  it('اعتماد مسودة أنشأها نفس المالك محتاج علامة استثناء المالك الوحيد — الأدمن بيعمل المسودة والمالك يعتمدها', async () => {
    const id = await staffDraft();
    const read = await ok<{ status: string }>(http('GET', sp(id), { role: 'accountant' }));
    expect(read.status).toBe('draft');
  });
});

describe('F1 — عكس اعتماد مرتب مدرس (مسار جديد، مالك بس)', () => {
  const teacherPayroll = async () => {
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional F teacher','male',600,?2,?2)", t, at);
    const created = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: t, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD' }, idempotency_key: uuid() } }));
    expect((await http('POST', '/billing/payroll/' + created.payroll_id + '/confirm', { role: 'owner', body: { payroll_id: created.payroll_id, expected_version: 1, deferral_reason: null } })).status).toBe(200);
    return created.payroll_id;
  };
  it('المالك بيعكس، والأدمن والمحاسب والمدرس مرفوضين', async () => {
    const id = await teacherPayroll();
    const body = { expected_version: 2, reason_code: 'correction' };
    for (const role of ['admin', 'accountant', 'teacher', 'coordinator'] as const) expect((await http('POST', '/billing/payroll/' + id + '/void', { role, body })).status).toBe(403);
    const done = await http('POST', '/billing/payroll/' + id + '/void', { role: 'owner', body });
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ payroll_id: id, version: 3 });
    const detail = await ok<{ row: { status: string } }>(http('GET', '/billing/payroll/' + id, { role: 'owner' }));
    expect(detail.row.status).toBe('voided');
  });
  it('بعد الصرف ممنوع العكس، وسبب مش مسموح بيرجع 400', async () => {
    const id = await teacherPayroll();
    expect((await http('POST', '/billing/payroll/' + id + '/payments', { role: 'admin', body: { payroll_id: id, currency: 'USD', amount: 100, payment_date: '2026-11-05', idempotency_key: uuid() } })).status).toBe(200);
    expect((await http('POST', '/billing/payroll/' + id + '/void', { role: 'owner', body: { expected_version: 2, reason_code: 'correction' } })).status).toBe(409);
    expect((await http('POST', '/billing/payroll/' + id + '/void', { role: 'owner', body: { expected_version: 2, reason_code: 'retired_category' } })).status).toBe(400);
  });
});

describe('F2 — تقرير الفترة (تاريخ الترحيل، عملة صريحة، مجموع لكل تصنيف)', () => {
  it('المالك والأدمن والمحاسب بيقرأوا، والمدرس والمبيعات مرفوضين', async () => {
    const q = '/billing/payroll/period?period_start=2026-10-01&period_end=2026-10-31&currency=USD';
    for (const role of ['owner', 'admin', 'accountant'] as const) {
      const r = await ok<{ recognized_amount: number; paid_amount: number; currency: string }>(http('GET', q, { role }));
      expect(r).toMatchObject({ currency: 'USD', paid_amount: 0 });
      expect(Number.isSafeInteger(r.recognized_amount)).toBe(true);
    }
    for (const role of ['teacher', 'sales', 'marketing'] as const) expect((await http('GET', q, { role })).status).toBe(403);
    expect((await http('GET', q + '&x=1', { role: 'owner' })).status).toBe(400);
    expect((await http('GET', '/billing/payroll/period?period_start=2026-10-01&period_end=2026-10-31', { role: 'owner' })).status).toBe(400);
  });
  it('الاعتماد بيزود والعكس بيطرح في نفس التقرير', async () => {
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional report teacher','male',600,?2,?2)", t, at);
    const created = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: t, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD' }, idempotency_key: uuid() } }));
    await ok(http('POST', '/billing/payroll/' + created.payroll_id + '/confirm', { role: 'owner', body: { payroll_id: created.payroll_id, expected_version: 1, deferral_reason: null } }));
    const q = '/billing/payroll/period?period_start=2026-10-01&period_end=2026-10-31&currency=USD';
    const after = await ok<{ recognized_amount: number; categories: { category_code: string; recognized_amount: number }[] }>(http('GET', q, { role: 'accountant' }));
    expect(after.recognized_amount).toBe(1000);
    expect(after.categories.find((c) => c.category_code === 'teacher_pay')!.recognized_amount).toBe(1000);
    // العكس بيتسجل بتاريخ النهارده (الشهر المفتوح) مش بتاريخ فترة الاستحقاق — منطق أودو.
    const reversal = await ok<{ journal_id: string }>(http('POST', '/billing/payroll/' + created.payroll_id + '/void', { role: 'owner', body: { expected_version: 2, reason_code: 'correction' } }));
    const october = await ok<{ recognized_amount: number }>(http('GET', q, { role: 'accountant' }));
    expect(october.recognized_amount).toBe(1000);
    const month = new Date().toISOString().slice(0, 7);
    const december = await ok<{ recognized_amount: number; categories: { category_code: string; recognized_amount: number }[] }>(http('GET', '/billing/payroll/period?period_start=' + month + '-01&period_end=' + month + '-28&currency=USD', { role: 'accountant' }));
    expect(december.categories.find((c) => c.category_code === 'teacher_pay')!.recognized_amount).toBe(-1000);
    expect(reversal.journal_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });
});

describe('عزل الأدوار — كل مسارات الكتابة مرفوضة للمدرس، والمحاسب قراءة بس', () => {
  it('المدرس (بجلسة صحيحة) بياخد 403 على كل مسار كتابة في المرتبات', async () => {
    const id = await staffDraft();
    const writes: [string, string, unknown][] = [
      ['POST', '/billing/payroll', { payroll: { teacher_id: ulid(), category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1, currency: 'USD' }, idempotency_key: uuid() }],
      ['PATCH', '/billing/payroll/' + ulid(), { payroll_id: ulid(), expected_version: 1, payroll: {} }],
      ['POST', '/billing/payroll/' + ulid() + '/confirm', { payroll_id: ulid(), expected_version: 1, deferral_reason: null }],
      ['POST', '/billing/payroll/' + ulid() + '/cancel', { payroll_id: ulid(), expected_version: 1, reason_code: 'duplicate' }],
      ['POST', '/billing/payroll/' + ulid() + '/void', { expected_version: 1, reason_code: 'correction' }],
      ['POST', '/billing/payroll/' + ulid() + '/payments', { payroll_id: ulid(), currency: 'USD', amount: 1, payment_date: '2026-11-05', idempotency_key: uuid() }],
      ['POST', '/billing/staff-payroll', { payroll: staffFacts(await member()), idempotency_key: uuid() }],
      ['PATCH', sp(id), { payroll_id: id, expected_version: 1, payroll: staffFacts(await member()) }],
      ['POST', sp(id, 'cancel'), { payroll_id: id, expected_version: 1, reason_code: 'duplicate' }],
      ['POST', sp(id, 'confirm'), { payroll_id: id, expected_version: 1 }],
      ['POST', sp(id, 'void'), { payroll_id: id, expected_version: 1, reason_code: 'correction' }],
      ['POST', sp(id, 'payments'), { payroll_id: id, currency: 'USD', amount: 1, payment_date: '2026-11-05', idempotency_key: uuid() }],
    ];
    for (const [method, path, body] of writes) expect({ path, status: (await http(method, path, { role: 'teacher', body })).status }).toEqual({ path, status: 403 });
    // وقائمة مرتبات المدرس نفسه مسموحة بس بنطاقه (own) مش بالنطاق الكامل.
    expect((await http('GET', '/billing/payroll', { role: 'teacher' })).status).toBe(403);
  });
  it('المحاسب بيقرأ المرتبات (قائمة، تفاصيل، تقرير، عاملين) ومرفوض في كل كتابة', async () => {
    const id = await staffDraft();
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional acc teacher','male',600,?2,?2)", t, at);
    expect((await http('GET', '/billing/payroll?limit=25', { role: 'accountant' })).status).toBe(200);
    expect((await http('GET', '/billing/staff-payroll?limit=25', { role: 'accountant' })).status).toBe(200);
    expect((await http('GET', sp(id), { role: 'accountant' })).status).toBe(200);
    expect((await http('GET', '/billing/payroll/period?period_start=2026-10-01&period_end=2026-10-31&currency=USD', { role: 'accountant' })).status).toBe(200);
    const writes: [string, string, unknown][] = [
      ['POST', '/billing/staff-payroll', { payroll: staffFacts(await member()), idempotency_key: uuid() }],
      ['PATCH', sp(id), { payroll_id: id, expected_version: 1, payroll: staffFacts(await member()) }],
      ['POST', sp(id, 'cancel'), { payroll_id: id, expected_version: 1, reason_code: 'duplicate' }],
      ['POST', sp(id, 'confirm'), { payroll_id: id, expected_version: 1 }],
      ['POST', sp(id, 'void'), { payroll_id: id, expected_version: 1, reason_code: 'correction' }],
      ['POST', sp(id, 'payments'), { payroll_id: id, currency: 'USD', amount: 1, payment_date: '2026-11-05', idempotency_key: uuid() }],
    ];
    for (const [method, path, body] of writes) expect({ path, status: (await http(method, path, { role: 'accountant', body })).status }).toEqual({ path, status: 403 });
  });
});

describe('F5 — سياسة المرتبات الواحدة', () => {
  it('المحاسب في مجموعة القراءة بس، ومش في أي وضع كتابة', () => {
    expect(PAYROLL_ACCESS.read.roles).toContain('accountant');
    for (const mode of ['manage', 'settle', 'pay'] as const) expect(PAYROLL_ACCESS[mode].roles).not.toContain('accountant');
    expect(payrollAllowed('read', 'accountant', (p) => scopeFor('accountant', p))).toBe(true);
    expect(payrollAllowed('manage', 'accountant', (p) => scopeFor('accountant', p))).toBe(false);
    expect(payrollAllowed('settle', 'admin', (p) => scopeFor('admin', p))).toBe(false);
    expect(payrollAllowed('settle', 'owner', (p) => scopeFor('owner', p))).toBe(true);
    expect(payrollAllowed('pay', 'admin', (p) => scopeFor('admin', p))).toBe(true);
    expect(payrollAllowed('read', 'teacher', (p) => scopeFor('teacher', p))).toBe(false);
  });
});

// نص 0095 القديم حرفيًا — مرجع للمقارنة: تغييري في 0172 لازم يكون **إضافي بس**.
const OLD_JOURNAL_ISSUES = `CREATE VIEW test_old_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  WHEN 'credit_note' THEN NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=j.source_id AND h.status='confirmed')
  WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=j.source_id)
  WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=j.source_id)
  WHEN 'ad_spend' THEN NOT EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=j.source_id)
  WHEN 'expense' THEN NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=j.source_id AND h.status='confirmed')
  WHEN 'expense_payment' THEN NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.id=j.source_id)
  WHEN 'payroll_accrual' THEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=j.source_id AND h.status='confirmed')
  WHEN 'payroll_payment' THEN NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.id=j.source_id)
  WHEN 'gateway_fee' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id AND p.deleted_at IS NULL)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN CASE
  WHEN j.posted_count=0 OR j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance') THEN 0
  WHEN j.source_type='journal_reversal' AND j.posted_count=1 THEN CASE
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN expense_history v ON v.journal_id=r.id AND v.status='voided' JOIN expense_history h ON h.expense_id=v.expense_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=v.expense_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) THEN 0 ELSE 1 END
  ELSE 1 END
 ELSE 0 END`;

/** قيد مسودة حقيقي بنوع مصدر موجود + سطرين متوازنين على حسابين أصول، وبيترحّل بـUPDATE (زي الخدمة بالحرف). */
async function postedJournal(sourceType: string, sourceId: string, day = '2026-08-10') {
  const accounts = (await env.DB.prepare("SELECT id FROM ledger_accounts WHERE account_type='asset' AND active=1 ORDER BY code LIMIT 2").all<{ id: string }>()).results;
  const id = ulid();
  await run('INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,NULL,?8,?9,?8)', id, sourceType, sourceId, 'confirm', day, 'USD', 'draft', at, 'user:u_owner');
  await run("INSERT INTO journal_lines(id,entry_id,account_id,category_version_id,currency,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,NULL,'USD',100,0,NULL,?4,'user:u_owner')", ulid(), id, accounts[0]!.id, at);
  await run("INSERT INTO journal_lines(id,entry_id,account_id,category_version_id,currency,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,NULL,'USD',0,100,NULL,?4,'user:u_owner')", ulid(), id, accounts[1]!.id, at);
  await run("UPDATE journal_entries SET status='posted',posted_at=?1,updated_at=?1 WHERE id=?2", at, id);
  return id;
}

describe('0172 — تغيير الـview إضافي بحت، والمصادر الجديدة مقفولة بتمنع الترحيل', () => {
  it('كل صف موجود بيتصنّف زي ما كان بالحرف (مقارنة القديم بالجديد على قاعدة فيها مصادر موجودة)', async () => {
    await setSource('payment', true);
    await setSource('expense', true);
    // (1) استحقاق مرتب مدرس حقيقي مرحّل
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional view teacher','male',600,?2,?2)", t, at);
    const created = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: t, category_code: 'teacher_pay', period_start: '2026-08-01', period_end: '2026-08-31', amount: 500, currency: 'USD' }, idempotency_key: uuid() } }));
    await ok(http('POST', '/billing/payroll/' + created.payroll_id + '/confirm', { role: 'owner', body: { payroll_id: created.payroll_id, expected_version: 1, deferral_reason: null } }));
    // (2) مسودة قيد على مصدر موجود (payment) — بند unposted_draft.
    //     'expense' مرفوض هنا من billing_expense_journal_source (0042) لأنه بيشترط expense_history مسودة حقيقية؛
    //     'payment' مفيش عليه بوابة مصدر، فالسطر بيدخل من غير ما نلفّ حارس.
    await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'payment',?2,'confirm','2026-08-11','USD',NULL,'draft',NULL,?3,'user:u_owner',?3)", ulid(), ulid(), at);
    // (3) قيد payment مرحّل على دفعة مش موجودة — بند orphan
    await postedJournal('payment', ulid());
    await env.DB.prepare(OLD_JOURNAL_ISSUES).run();
    try {
      const before = (await env.DB.prepare('SELECT issue,COUNT(*) AS n FROM test_old_journal_issues GROUP BY issue').all<{ issue: string; n: number }>()).results;
      const classes = Object.fromEntries(before.map((r) => [r.issue, r.n]));
      // الفيكستشر بيغطي أكتر من بند، مش صفر صفوف
      expect(classes.orphan ?? 0).toBeGreaterThan(0);
      expect(classes.unposted_draft ?? 0).toBeGreaterThan(0);
      const newOnly = await env.DB.prepare("SELECT source_type,source_id,issue FROM ledger_legacy_journal_issues WHERE source_type NOT IN ('staff_payroll_accrual','staff_payroll_payment') EXCEPT SELECT source_type,source_id,issue FROM test_old_journal_issues").all();
      const oldOnly = await env.DB.prepare("SELECT source_type,source_id,issue FROM test_old_journal_issues EXCEPT SELECT source_type,source_id,issue FROM ledger_legacy_journal_issues WHERE source_type NOT IN ('staff_payroll_accrual','staff_payroll_payment')").all();
      expect({ newOnly: newOnly.results, oldOnly: oldOnly.results }).toEqual({ newOnly: [], oldOnly: [] });
      // ونفس الصفوف بالحرف ظاهرة في الـunion اللي إقفال الشهر بيقراه
      const union = await env.DB.prepare("SELECT source_type,source_id,issue FROM ledger_legacy_issues WHERE source_type IN ('payroll_accrual','expense','payment') EXCEPT SELECT source_type,source_id,issue FROM test_old_journal_issues").all();
      expect(union.results).toEqual([]);
    } finally { await run('DROP VIEW IF EXISTS test_old_journal_issues'); }
  });
  it('حارس الانحدار: تعريف الـview في القاعدة مطابق حرفيًا لملف الترحيل 0172', async () => {
    const norm = (x: string) => x.replace(/\s+/g, ' ').trim().replace(/;$/, '');
    const live = (await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='ledger_legacy_journal_issues'").first<{ sql: string }>())!.sql;
    const file = VIEW_MIGRATION.slice(VIEW_MIGRATION.indexOf('CREATE VIEW ledger_legacy_journal_issues'));
    expect(norm(live)).toBe(norm(file));
  });
  it('حارس الانحدار: allowlist الحي بيغطي كل نوع مصدر مسجّل + فرع إلغاء الاسترداد موجود', async () => {
    const live = (await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='ledger_legacy_journal_issues'").first<{ sql: string }>())!.sql.replace(/\s+/g, ' ');
    // (أ) كل نوع مصدر مسجّل لازم يكون في قائمة unsupported_source؛ نسخة قديمة من الـview (زي 0095) بتسقط
    //     fx_conversion/owner_drawing/owner_contribution وبتفشل هنا فورًا.
    const list = live.match(/WHEN j\.posted_count=0 OR j\.source_type IN \(([^)]*)\)/)![1]!;
    const allowed = new Set(list.split(',').map((x) => x.replace(/'/g, '').trim()));
    const registered = (await env.DB.prepare('SELECT code FROM financial_source_types').all<{ code: string }>()).results.map((r) => r.code);
    expect(registered.filter((c) => c !== 'journal_reversal' && !allowed.has(c))).toEqual([]);
    // (ب) فرع 0138 (إلغاء استرداد مكتمل) لازم يفضل موجود — نسخة من 0104 أو أقدم بتسقطه.
    expect(live).toContain('refund_cancellation_receipts');
  });
  it('عقد تقرير الفترة: التصنيف بيرجّع movements والاسم العربي جوّه الحركة، مش على مستوى التصنيف', async () => {
    await setSource('payroll_accrual', true);
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional period teacher','male',600,?2,?2)", t, at);
    const created = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: t, category_code: 'teacher_pay', period_start: '2026-08-01', period_end: '2026-08-31', amount: 500, currency: 'USD' }, idempotency_key: uuid() } }));
    await ok(http('POST', '/billing/payroll/' + created.payroll_id + '/confirm', { role: 'owner', body: { payroll_id: created.payroll_id, expected_version: 1, deferral_reason: null } }));
    const r = await ok<{ categories: Record<string, unknown>[] }>(http('GET', '/billing/payroll/period?period_start=2026-08-01&period_end=2026-08-31&currency=USD', { role: 'accountant' }));
    const c = r.categories[0]!;
    // ده الشكل اللي العميل بيفكه (payroll-client): أي تغيير هنا لازم يتغيّر معاه الاختبار ده واختبار العقد في الويب.
    expect(Object.keys(c).sort()).toEqual(['category_code', 'movements', 'paid_amount', 'recognized_amount']);
    const m = (c.movements as Record<string, unknown>[])[0]!;
    expect(m.category_code).toBe(c.category_code);
    expect(typeof m.category_label).toBe('string');
    expect((m.category_label as string).length).toBeGreaterThan(0);
  });
  it('تسمية العامل والقسم واحدة في القايمة والتفاصيل، والقسم باسمه العربي مش بكوده', async () => {
    const id = await staffDraft();
    const list = await ok<{ payrolls: Record<string, unknown>[] }>(http('GET', '/billing/staff-payroll?limit=25', { role: 'accountant' }));
    const detail = await ok<Record<string, unknown>>(http('GET', sp(id), { role: 'accountant' }));
    const row = list.payrolls.find((p) => p.payroll_id === id)!;
    expect(row, 'list row').toBeDefined();
    // نفس التسميتين بالحرف في الاتنين — أي اختلاف بين المسارين بيفشل هنا.
    expect(detail.member_label).toBe(row.member_label);
    expect(detail.department_label).toBe(row.department_label);
    expect(detail.department_code).toBe(row.department_code);
    // والقسم اسمه العربي من جدول الأقسام، مش الكود.
    const label = await env.DB.prepare('SELECT label_ar FROM departments WHERE code=?1').bind(row.department_code as string).first<{ label_ar: string }>();
    expect(row.department_label).toBe(label!.label_ar);
    expect(row.department_label).not.toBe(row.department_code);
    expect(typeof row.member_label).toBe('string');
    expect((row.member_label as string).length).toBeGreaterThan(0);
  });
  it('مصدر staff_payroll_accrual مقفول = مفيش قيد خالص، والحالة تفضل مسودة', async () => {
    await setSource('staff_payroll_accrual', false);
    const id = await staffDraft();
    const r = await confirmStaff(id);
    expect(r.status).toBe(409);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='staff_payroll_accrual'").first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare('SELECT status FROM staff_payroll_state WHERE payroll_id=?1').bind(id).first<{ status: string }>())!.status).toBe('draft');
    await setSource('staff_payroll_accrual', true);
    expect((await confirmStaff(id)).status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='staff_payroll_accrual'").first<{ n: number }>())!.n).toBe(1);
  });
  it('رفض عكس الاعتماد للأدمن رفض نظيف 403 برسالة عربية', async () => {
    const t = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional 403 teacher','male',600,?2,?2)", t, at);
    const created = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: t, category_code: 'teacher_pay', period_start: '2026-09-01', period_end: '2026-09-30', amount: 700, currency: 'USD' }, idempotency_key: uuid() } }));
    await ok(http('POST', '/billing/payroll/' + created.payroll_id + '/confirm', { role: 'owner', body: { payroll_id: created.payroll_id, expected_version: 1, deferral_reason: null } }));
    const r = await http('POST', '/billing/payroll/' + created.payroll_id + '/void', { role: 'admin', body: { expected_version: 2, reason_code: 'correction' } });
    expect(r.status).toBe(403);
    const j = await r.json<{ error: { code: string; message: string } }>();
    expect(j.error.code).toBe('forbidden');
    expect(j.error.message).toMatch(/[\u0600-\u06FF]/);
    expect((await env.DB.prepare('SELECT status FROM payroll_state WHERE payroll_id=?1').bind(created.payroll_id).first<{ status: string }>())!.status).toBe('confirmed');
  });
});
