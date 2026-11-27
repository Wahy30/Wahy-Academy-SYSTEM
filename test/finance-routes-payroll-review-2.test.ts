// Finance routes pilot — group C follow-up (message 4): the two surviving mutants. Tests only; fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Authorization } from '../src/contracts/api';
import { ulid } from '../src/shared/ulid';
import { ownTeacher } from '../src/modules/billing/finance-auth';
import { resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid, user } from './support/finance-routes';

const snapshot = snapshotOf(['payroll_documents', 'payroll_history', 'payroll_payments']);
const at = new Date().toISOString();
async function cleanup() {
  await wipe([...LEDGER_GUARDS, ...['payroll_payments', 'payroll_history', 'payroll_documents'].map((x) => 'billing_' + x + '_no_delete')], ['payroll_payments', 'payroll_history', 'payroll_documents', 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('payroll_accrual', false);
}
let teacherId: string;
beforeEach(async () => {
  await cleanup(); await resetFamilies(); teacherId = ulid();
  await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'u_teacher','Fictional teacher','male',600,1,?2,?2)", teacherId, at);
  await setSource('payroll_accrual', true);
});
afterEach(cleanup);
const facts = (over: Record<string, unknown> = {}) => ({ teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD', ...over });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: facts(over), idempotency_key: uuid() } }))).payroll_id;
const pp = (id: string, a = '') => '/billing/payroll/' + id + (a ? '/' + a : '');
const confirm = (id: string, v: number) => http('POST', pp(id, 'confirm'), { role: 'admin', body: { payroll_id: id, expected_version: v, deferral_reason: null } });

describe('(1) non-draft guard in the ConfirmBlock query', () => {
  it('confirmed and cancelled documents in a closed period report confirmation_block null; confirming them again is refused', async () => {
    const c = await draft();await ok(confirm(c, 1));
    const x = await draft({ period_start: '2026-10-05', period_end: '2026-10-20' });
    await ok(http('POST', pp(x, 'cancel'), { role: 'admin', body: { payroll_id: x, expected_version: 1, reason_code: 'duplicate' } }));
    await closeMonth('2026-10');
    // The lock (and, for the cancelled one, the overlap with c) would produce a block if the status guard were removed.
    expect(await ok(http('GET', pp(c), { role: 'admin' }))).toMatchObject({ row: { status: 'confirmed' }, confirmation_block: null });
    expect(await ok(http('GET', pp(x), { role: 'admin' }))).toMatchObject({ row: { status: 'cancelled' }, confirmation_block: null });
    await expectError(snapshot, () => confirm(c, 2), 409, 'conflict');
    await expectError(snapshot, () => confirm(x, 2), 409, 'conflict');
  });
  it('control: a draft in the same closed period does report closed_period', async () => {
    const d = await draft();await closeMonth('2026-10');
    expect(await ok(http('GET', pp(d), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'closed_period' } });
  });
});

describe('(2) own-scope layer alone via the ownTeacher lookup seam', () => {
  const fakeC = (a: Authorization) => ({ var: { auth: a }, env: { DB: env.DB } }) as never;
  const valid: Authorization = { principal: user('teacher'), permission: 'payroll.read', scope: 'own' };
  it('a valid teacher principal is denied when the grant lookup reports a non-own scope', async () => {
    for (const scope of ['all', 'team', null]) await expect(ownTeacher(fakeC(valid), () => scope)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('control: the same principal with an own lookup resolves its linked profile', async () => {
    expect(await ownTeacher(fakeC(valid), () => 'own')).toEqual({ db: env.DB, teacherId });
  });
});
