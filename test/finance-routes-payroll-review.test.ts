// Finance routes pilot — review tests for group C (payroll). Single-layer: each test fails if exactly one guard is removed.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Authorization } from '../src/contracts/api';
import { ulid } from '../src/shared/ulid';
import { ownTeacher } from '../src/modules/billing/finance-auth';
import { TEACHER_IDS_OF_USER_SQL } from '../src/modules/teachers/queries';
import { readPayrollDetail } from '../src/modules/billing/finance-payroll';
import { createPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll } from '../src/modules/billing/payroll-ledger';
import { resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid, sctx, user } from './support/finance-routes';

const tables = ['payroll_documents', 'payroll_history', 'payroll_payments'];
const snapshot = snapshotOf(tables);
const at = new Date().toISOString();
async function cleanup() {
  await wipe([...LEDGER_GUARDS, ...['payroll_payments', 'payroll_history', 'payroll_documents'].map((x) => 'billing_' + x + '_no_delete')], ['payroll_payments', 'payroll_history', 'payroll_documents', 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('payroll_accrual', false);
}
let mine: string, theirs: string;
const teacher = async (userId: string | null) => { const id = ulid();await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,?2,'Fictional teacher','male',600,1,?3,?3)", id, userId, at);return id; };
beforeEach(async () => { await cleanup(); await resetFamilies(); mine = await teacher('u_teacher'); theirs = await teacher('u_teacher2'); await setSource('payroll_accrual', true); });
afterEach(cleanup);
const facts = (over: Record<string, unknown> = {}) => ({ teacher_id: mine, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD', ...over });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ payroll_id: string }>(http('POST', '/billing/payroll', { role: 'admin', body: { payroll: facts(over), idempotency_key: uuid() } }))).payroll_id;
const confirmed = async (over: Record<string, unknown>) => { const id = await draft(over);await ok(http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { payroll_id: id, expected_version: 1, deferral_reason: null } }));return id; };
const fakeC = (a: Authorization) => ({ var: { auth: a }, env: { DB: env.DB } }) as never;
const teacherAuth = (over: Partial<Authorization> = {}): Authorization => ({ principal: user('teacher'), permission: 'payroll.read', scope: 'own', ...over });
const own = () => 'own';

describe('PO teacher-own layers', () => {
  it('control: the real teacher principal resolves its single linked profile', async () => {
    expect(await ownTeacher(fakeC(teacherAuth()))).toEqual({ db: env.DB, teacherId: mine });
  });
  it('(1) own-scope layer alone: a teacher principal authorized with scope all is denied', async () => {
    await expect(ownTeacher(fakeC(teacherAuth({ scope: 'all' })))).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('(1) SQL own scope: rows of another teacher never appear on /mine', async () => {
    await confirmed({ teacher_id: theirs });
    expect((await ok<{ rows: unknown[] }>(http('GET', '/billing/payroll/mine', { role: 'teacher' }))).rows).toEqual([]);
  });
  it('(2) teacher-role layer alone: an admin principal (users row u_teacher) with an own grant lookup is denied', async () => {
    const a: Authorization = { principal: { kind: 'user', userId: 'u_teacher', role: 'admin' }, permission: 'payroll.read', scope: 'own' };
    await expect(ownTeacher(fakeC(a), own)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('(3) link guard: zero linked profiles = 404, two linked profiles = 404 (fail closed)', async () => {
    await run('UPDATE teachers SET user_id=NULL WHERE id=?1', mine);
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'teacher' }), 404, 'not_found', 'linked teacher profile unavailable');
    await run('UPDATE teachers SET user_id=?2 WHERE id=?1', mine, 'u_teacher');
    // teachers.user_id is UNIQUE in the DB; a read stub feeds two links to pin the adapter's own fail-closed branch.
    const two = new Proxy(env.DB, { get(t, k) {
      if (k === 'prepare') return (q: string) => q.startsWith(TEACHER_IDS_OF_USER_SQL) ? { bind: () => ({ all: async () => ({ results: [{ id: mine }, { id: theirs }] }) }) } : t.prepare(q);
      const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v;
    } }) as D1Database;
    await expect(ownTeacher({ var: { auth: teacherAuth() }, env: { DB: two } } as never)).rejects.toMatchObject({ code: 'not_found' });
  });
  it('/mine is scoped in SQL before pagination: newer foreign rows never shorten or empty the own page', async () => {
    const a = await confirmed({ period_start: '2026-08-01', period_end: '2026-08-31' }), b = await confirmed({ period_start: '2026-09-01', period_end: '2026-09-30' });
    for (const m of ['07', '08', '09']) await confirmed({ teacher_id: theirs, period_start: '2026-' + m + '-01', period_end: '2026-' + m + '-28' });
    const p1 = await ok<{ rows: { payroll_id: string }[]; next_cursor: string | null }>(http('GET', '/billing/payroll/mine?limit=1', { role: 'teacher' }));
    expect(p1.rows.map((r) => r.payroll_id)).toEqual([b]);expect(p1.next_cursor).toBe(b);
    const p2 = await ok<typeof p1>(http('GET', '/billing/payroll/mine?limit=1&cursor=' + p1.next_cursor, { role: 'teacher' }));
    expect(p2).toEqual({ rows: [expect.objectContaining({ payroll_id: a })], next_cursor: null });
  });
});

describe('PAY list / detail projection layers', () => {
  it('(4) cursor validation on /payroll and /mine', async () => {
    await expectError(snapshot, () => http('GET', '/billing/payroll?cursor=not-a-ulid', { role: 'admin' }), 400, 'validation', 'invalid cursor');
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine?cursor=not-a-ulid', { role: 'teacher' }), 400, 'validation', 'invalid cursor');
  });
  /** Read stub over the payroll row projection query only: lets a test feed facts the DB CHECKs would never store. */
  const stubRow = (patch: Record<string, unknown>) => new Proxy(env.DB, { get(t, k) {
    if (k === 'prepare') return (q: string) => {
      const s = t.prepare(q);if (!q.includes('FROM payroll_state s')) return s;
      return { bind: (...a: unknown[]) => ({ first: async () => { const r = await s.bind(...a).first<Record<string, unknown>>();return r ? { ...r, ...patch } : r; } }) };
    };
    const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v;
  } }) as D1Database;
  it('(8) posting_date never leaks for a draft even if a row carried one', async () => {
    const id = await draft(), r = await readPayrollDetail({ ...sctx(user('admin')), db: stubRow({ posting_date: '2026-10-31' }) }, id);
    expect(r.row).toMatchObject({ status: 'draft', posting_date: null, paid_amount: null, outstanding: null });
  });
  it('(9) paid balance check: paid > amount, negative, or nonzero on a non-confirmed row = 409', async () => {
    const id = await draft(), c = await confirmed({ period_start: '2026-09-01', period_end: '2026-09-30' });
    await expect(readPayrollDetail({ ...sctx(user('admin')), db: stubRow({ paid: 1 }) }, id)).rejects.toMatchObject({ code: 'conflict', message: 'payroll balance invalid' });
    await expect(readPayrollDetail({ ...sctx(user('admin')), db: stubRow({ paid: 1001 }) }, c)).rejects.toMatchObject({ code: 'conflict' });
    await expect(readPayrollDetail({ ...sctx(user('admin')), db: stubRow({ paid: -1 }) }, c)).rejects.toMatchObject({ code: 'conflict' });
    expect((await readPayrollDetail(sctx(user('admin')), c)).row).toMatchObject({ paid_amount: 0, outstanding: 1000 });
  });
});

describe('PAY-07 confirm layers', () => {
  const sameDay = async () => (await createPayroll(sctx(user('admin')), { payroll: facts({ period_start: '2026-10-15', period_end: '2026-10-15' }), idempotency_key: uuid() })).payroll_id;
  it('(5) strict period on confirm: an equal-date draft from an older client cannot be confirmed (400), no write', async () => {
    const id = await sameDay();
    await expectError(snapshot, () => http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { payroll_id: id, expected_version: 1, deferral_reason: null } }), 400, 'validation', 'payroll period must end after it starts');
  });
  it('(6) non-draft guard: an already-confirmed historical equal-date document still replays (strict rule only applies to drafts)', async () => {
    const id = await sameDay(), r = await confirmPayroll(sctx(user('admin')), { payroll_id: id, expected_version: 1, deferral_reason: null });
    expect(await ok(http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { payroll_id: id, expected_version: 1, deferral_reason: null } }))).toEqual(r);
  });
  it('(6) cancelled document confirm = 409', async () => {
    const id = await draft();await ok(http('POST', '/billing/payroll/' + id + '/cancel', { role: 'admin', body: { payroll_id: id, expected_version: 1, reason_code: 'duplicate' } }));
    await expectError(snapshot, () => http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { payroll_id: id, expected_version: 2, deferral_reason: null } }), 409, 'conflict');
  });
  it('(7) confirm requires the body payroll_id (bindId required) and it must match the path', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { expected_version: 1, deferral_reason: null } }), 400, 'validation', 'payroll_id required');
    await expectError(snapshot, () => http('POST', '/billing/payroll/' + id + '/confirm', { role: 'admin', body: { payroll_id: ulid(), expected_version: 1, deferral_reason: null } }), 400, 'validation', 'path and body id differ');
  });
});
