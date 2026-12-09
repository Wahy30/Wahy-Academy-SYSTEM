// عيب QA R-58 (٩ ديسمبر ٢٠٢٦): كارت الاستحقاق في `#/payrollOwn` مش لينك، ومفيش مسار قراءة لصاحب الاستحقاق
// (`/billing/payroll/:id` بوابة PR = مالك/أدمن بس، فالمدرس كان بياخد 403 لو حاول يفتح تفاصيل استحقاقه).
// المسار الجديد `/billing/payroll/mine/:id` بيقرا بنفس إسقاط الإدارة بس محدود على مدرس الجلسة،
// والاستحقاق المعتمد أو المعكوس بس — المسودة والملغي مش استحقاق اتصرف.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';

const tables = ['payroll_documents', 'payroll_history', 'payroll_payments', 'period_lock_actions'];
const snapshot = snapshotOf(tables);
const at = new Date().toISOString();
async function cleanup() {
  const t = ['payroll_payments', 'payroll_history', 'payroll_documents'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('payroll_accrual', false);
  await setSource('payroll_payment', false);
  await setSource('journal_reversal', false);
}
let teacherId: string, otherTeacher: string;
async function teacher(userId: string | null) {
  const id = ulid();
  await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,?2,'Fictional teacher','male',600,1,?3,?3)", id, userId, at);
  return id;
}
beforeEach(async () => {
  await cleanup();
  await resetFamilies();
  await setSource('payroll_accrual', true);
  await setSource('payroll_payment', true);
  await setSource('journal_reversal', true);
  teacherId = await teacher('u_teacher');
  otherTeacher = await teacher('u_teacher2');
});
afterEach(cleanup);
const facts = (over: Record<string, unknown> = {}) => ({ teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD', ...over });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: facts(over), idempotency_key: uuid() } }))).payroll_id;
const pp = (id: string, a = '') => '/billing/payroll/' + id + (a ? '/' + a : '');
const confirm = (id: string, v = 1) => http('POST', pp(id, 'confirm'), { role: 'owner', body: { payroll_id: id, expected_version: v, deferral_reason: null } });
type Detail = { row: Record<string, unknown>; confirmation_block: unknown };
async function must<T = Record<string, unknown>>(label: string, r: Response | Promise<Response>) {
  const res = await r; const j = await res.clone().json<T>();
  if (res.status !== 200) throw new Error(label + ' -> ' + res.status + ' ' + JSON.stringify(j));
  return j;
}

describe('تفاصيل استحقاق المدرس لصاحبه (R-58)', () => {
  it('المدرس بيفتح استحقاقه المعتمد بنفس الصف اللي الإدارة بتقراه', async () => {
    const id = await draft();
    await ok(confirm(id));
    const own = await ok<Detail>(http('GET', '/billing/payroll/mine/' + id, { role: 'teacher' }));
    const admin = await ok<Detail>(http('GET', pp(id), { role: 'admin' }));
    expect(own).toEqual(admin);
    expect(own.row).toMatchObject({ payroll_id: id, status: 'confirmed', teacher_id: teacherId, amount: 1000, currency: 'USD', paid_amount: 0, outstanding: 1000 });
    expect(own.confirmation_block).toBeNull();
  });

  it('استحقاق مدرس تاني أو مسودة أو ملغي = 404، والاستحقاق المعكوس بيتقرا', async () => {
    const theirs = await draft({ teacher_id: otherTeacher });
    await must('confirm theirs', confirm(theirs));
    const mineDraft = await draft({ period_start: '2026-11-01', period_end: '2026-11-05' });
    const mineCancelled = await draft({ period_start: '2026-09-01', period_end: '2026-09-30' });
    await must('cancel', http('POST', pp(mineCancelled, 'cancel'), { role: 'admin', body: { payroll_id: mineCancelled, expected_version: 1, reason_code: 'incorrect_calculation' } }));
    const mineVoided = await draft({ period_start: '2026-08-01', period_end: '2026-08-31' });
    await must('confirm mineVoided', confirm(mineVoided));
    await must('void', http('POST', pp(mineVoided, 'void'), { role: 'owner', body: { expected_version: 2, reason_code: 'correction' } }));

    const own = (id: string) => http('GET', '/billing/payroll/mine/' + id, { role: 'teacher' });
    await expectError(snapshot, () => own(theirs), 404, 'not_found');
    await expectError(snapshot, () => own(mineDraft), 404, 'not_found');
    await expectError(snapshot, () => own(mineCancelled), 404, 'not_found');
    expect(await ok<Detail>(own(mineVoided))).toMatchObject({ row: { payroll_id: mineVoided, status: 'voided', paid_amount: null, outstanding: null } });
  });

  it('المسار الشخصي للمدرس بس، ومعرّف غلط 400، وأي query زيادة 400', async () => {
    const id = await draft();
    await ok(confirm(id));
    for (const role of ['owner', 'admin', 'sales', 'marketing', 'coordinator', 'accountant'] as const) {
      await expectError(snapshot, () => http('GET', '/billing/payroll/mine/' + id, { role }), 403, 'forbidden');
    }
    await expectError(snapshot, () => http('GET', pp(id), { role: 'teacher' }), 403, 'forbidden');
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine/nope', { role: 'teacher' }), 400, 'validation');
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine/' + ulid(), { role: 'teacher' }), 404, 'not_found');
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine/' + id + '?limit=5', { role: 'teacher' }), 400, 'validation');
    // المدرس من غير ملف مترابط = 404، زي القايمة.
    await run('UPDATE teachers SET user_id=NULL WHERE id=?1', teacherId);
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine/' + id, { role: 'teacher' }), 404, 'not_found');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM payroll_documents').first('n')).toBe(1);
  });
});
