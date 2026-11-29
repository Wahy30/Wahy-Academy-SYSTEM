// Slice D (Ahmed, 29 Nov 2026): the administration records salary payments by hand over HTTP. Fictional fixtures only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
import { ROLES, http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid, closeMonth } from './support/finance-routes';

const tables = ['payroll_documents', 'payroll_history', 'payroll_payments', 'period_lock_actions'];
const snapshot = snapshotOf(tables), at = new Date().toISOString();
async function cleanup() {
  const t = ['payroll_payments', 'payroll_history', 'payroll_documents'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('payroll_accrual', false);await setSource('payroll_payment', false);
}
let teacherId: string;
beforeEach(async () => {
  await cleanup();await resetFamilies();teacherId = ulid();
  await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'u_teacher','Fictional teacher','male',600,1,?2,?2)", teacherId, at);
});
afterEach(cleanup);
const pp = (id: string, a = '') => '/billing/payroll/' + id + (a ? '/' + a : '');
async function confirmed() {
  await setSource('payroll_accrual', true);await setSource('payroll_payment', true);
  const { payroll_id: id } = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD' }, idempotency_key: uuid() } }));
  await ok(http('POST', pp(id, 'confirm'), { role: 'owner', body: { payroll_id: id, expected_version: 1, deferral_reason: null } }));
  return id;
}
const pay = (id: string, amount: number, role: (typeof ROLES)[number] = 'admin', key = uuid(), day = '2026-11-05') => http('POST', pp(id, 'payments'), { role, body: { payroll_id: id, currency: 'USD', amount, payment_date: day, idempotency_key: key } });

describe('payroll payment route', () => {
  it('admin records partial payments; replay is idempotent; overpay is refused; outstanding drops', async () => {
    const id = await confirmed(), key = uuid();
    const a = await ok<{ payroll_payment_id: string }>(pay(id, 400, 'admin', key));
    expect(await ok(pay(id, 400, 'admin', key))).toEqual(a);
    await expectError(snapshot, () => pay(id, 601), 409, 'conflict', 'payroll payment exceeds outstanding');
    await ok(pay(id, 600, 'owner'));
    expect(await ok(http('GET', pp(id), { role: 'admin' }))).toMatchObject({ row: { paid_amount: 1000, outstanding: 0 } });
  });
  it('only owner and admin; drafts cannot be paid; body id must match path', async () => {
    const id = await confirmed();
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) await expectError(snapshot, () => pay(id, 100, role), 403, 'forbidden');
    await expectError(snapshot, () => http('POST', pp(id, 'payments'), { role: 'admin', body: { payroll_id: ulid(), currency: 'USD', amount: 1, payment_date: '2026-11-05', idempotency_key: uuid() } }), 400, 'validation');
    const { payroll_id: d } = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-09-01', period_end: '2026-09-30', amount: 500, currency: 'USD' }, idempotency_key: uuid() } }));
    await expectError(snapshot, () => pay(d, 100), 409, 'conflict', 'confirmed payroll unavailable for payment');
  });
});

describe('closed months stay untouched (Ahmed, 29 Nov 2026)', () => {
  it('a month with a closed month after it takes no postings; the detail screen says closed', async () => {
    await setSource('payroll_accrual', true);await setSource('payroll_payment', true);
    const { payroll_id: id } = await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: { teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-09-01', period_end: '2026-09-30', amount: 500, currency: 'USD' }, idempotency_key: uuid() } }));
    await closeMonth('2026-10');
    expect(await ok(http('GET', pp(id), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'closed_period' } });
    await expectError(snapshot, () => http('POST', pp(id, 'confirm'), { role: 'owner', body: { payroll_id: id, expected_version: 1, deferral_reason: null } }), 409, 'conflict', 'payroll period locked; explicit deferral required');
  });
});
