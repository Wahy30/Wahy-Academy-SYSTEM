// Finance routes pilot — PAY-01..08 over real HTTP. Fictional fixtures only; owner unconfirmed.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
import { ROLES, http, ok, expectError, run, snapshotOf, businessOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';

const tables = ['payroll_documents', 'payroll_history', 'payroll_payments', 'period_lock_actions'];
const snapshot = snapshotOf(tables), business = businessOf(tables);
const at = new Date().toISOString();
async function cleanup() {
  const t = ['payroll_payments', 'payroll_history', 'payroll_documents'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('payroll_accrual', false);
}
let teacherId: string, otherTeacher: string;
async function teacher(userId: string | null, active = 1) {
  const id = ulid();await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,?2,'Fictional teacher','male',600,?3,?4,?4)", id, userId, active, at);return id;
}
beforeEach(async () => { await cleanup(); await resetFamilies(); teacherId = await teacher('u_teacher'); otherTeacher = await teacher('u_teacher2'); });
afterEach(cleanup);
const facts = (over: Record<string, unknown> = {}) => ({ teacher_id: teacherId, category_code: 'teacher_pay', period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD', ...over });
const create = (payroll: unknown, role: 'owner' | 'admin' = 'admin', key = uuid()) => http('POST', '/billing/payroll', { role, body: { payroll, idempotency_key: key } });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ payroll_id: string }>(create(facts(over)))).payroll_id;
const pp = (id: string, a = '') => '/billing/payroll/' + id + (a ? '/' + a : '');
const confirm = (id: string, v = 1, role: 'owner' | 'admin' = 'owner') => http('POST', pp(id, 'confirm'), { role, body: { payroll_id: id, expected_version: v, deferral_reason: null } });

describe('PAY gates (PR / PW / PO)', () => {
  it.each(ROLES)('%s on admin payroll routes', async (role) => {
    const id = await draft(), allowed = role === 'owner' || role === 'admin';
    const calls: [string, string, unknown][] = [['GET', '/billing/payroll?limit=25', undefined], ['GET', '/billing/payroll/categories', undefined], ['GET', pp(id), undefined], ['POST', '/billing/payroll', { payroll: facts({ amount: 5 }), idempotency_key: uuid() }],
      ['PATCH', pp(id), { payroll_id: id, expected_version: 1, payroll: facts({ amount: 7 }) }], ['POST', pp(id, 'cancel'), { payroll_id: id, expected_version: 1, reason_code: 'duplicate' }], ['POST', pp(id, 'confirm'), { payroll_id: id, expected_version: 1, deferral_reason: null }]];
    for (const [method, path, body] of calls.slice(0, allowed ? 4 : 7)) {
      if (allowed) await ok(http(method, path, { role, body }));
      else await expectError(snapshot, () => http(method, path, { role, body }), 403, 'forbidden');
    }
  });
  it('static routes are not parsed as ids; invalid id 400; missing 404; unknown query 400', async () => {
    expect(await ok(http('GET', '/billing/payroll/categories', { role: 'admin' }))).toMatchObject({ rows: expect.arrayContaining([expect.objectContaining({ code: 'teacher_pay', number: '5010', label: expect.any(String) })]) });
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'admin' }), 403, 'forbidden');
    await expectError(snapshot, () => http('GET', pp('nope'), { role: 'admin' }), 400, 'validation');
    await expectError(snapshot, () => http('GET', pp(ulid()), { role: 'admin' }), 404, 'not_found');
    await expectError(snapshot, () => http('GET', '/billing/payroll?teacher_id=' + teacherId, { role: 'admin' }), 400, 'validation');
    await expectError(snapshot, () => http('GET', '/billing/payroll?limit=101', { role: 'admin' }), 400, 'validation');
  });
});

describe('PAY-01/04 list + detail', () => {
  it('bounded stable pagination without duplicates; balances only for confirmed', async () => {
    const ids: string[] = [];for (let i = 0; i < 5; i++) ids.push(await draft({ amount: 100 + i }));
    const a = await ok<{ rows: { payroll_id: string; paid_amount: unknown; outstanding: unknown; posting_date: unknown }[]; next_cursor: string | null }>(http('GET', '/billing/payroll?limit=3', { role: 'owner' }));
    expect(a.rows).toHaveLength(3);expect(a.next_cursor).toBe(a.rows[2]!.payroll_id);
    const b = await ok<typeof a>(http('GET', '/billing/payroll?limit=3&cursor=' + a.next_cursor, { role: 'owner' }));
    expect(b.rows).toHaveLength(2);expect(b.next_cursor).toBeNull();
    expect(new Set([...a.rows, ...b.rows].map((r) => r.payroll_id))).toEqual(new Set(ids));
    expect(a.rows.every((r) => r.paid_amount === null && r.outstanding === null && r.posting_date === null)).toBe(true);
  });
  it('detail with ConfirmBlock: null, overlap (inclusive endpoints), closed_period (precedence); non-draft null', async () => {
    await setSource('payroll_accrual', true); await setSource('payroll_payment', true);
    const first = await draft();await ok(confirm(first));
    const touching = await draft({ period_start: '2026-10-31', period_end: '2026-11-05' }), disjoint = await draft({ period_start: '2026-11-01', period_end: '2026-11-05' });
    const other = await draft({ teacher_id: otherTeacher }), egp = await draft({ currency: 'EGP', period_start: '2026-10-10', period_end: '2026-10-20' });
    expect(await ok(http('GET', pp(touching), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'overlap', period_start: '2026-10-01', period_end: '2026-10-31' } });
    expect((await ok<{ confirmation_block: unknown }>(http('GET', pp(disjoint), { role: 'admin' }))).confirmation_block).toBeNull();
    expect((await ok<{ confirmation_block: unknown }>(http('GET', pp(other), { role: 'admin' }))).confirmation_block).toBeNull();
    expect(await ok(http('GET', pp(egp), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'overlap' } });
    const d = await ok<{ row: Record<string, unknown>; confirmation_block: unknown }>(http('GET', pp(first), { role: 'admin' }));
    expect(d).toEqual({ row: { payroll_id: first, version: 2, status: 'confirmed', teacher_id: teacherId, category_code: 'teacher_pay', category_label: expect.any(String), period_start: '2026-10-01', period_end: '2026-10-31', amount: 1000, currency: 'USD', posting_date: '2026-10-31', paid_amount: 0, outstanding: 1000 }, confirmation_block: null });
    await expectError(snapshot, () => confirm(touching), 409, 'conflict');
    await expectError(snapshot, () => confirm(egp), 409, 'conflict');
    await ok(confirm(disjoint));
    await closeMonth('2026-10');
    expect(await ok(http('GET', pp(egp), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'closed_period' } });
    expect(await ok(http('GET', pp(touching), { role: 'admin' }))).toMatchObject({ confirmation_block: { kind: 'overlap' } });
  });
});

describe('PAY-05..08 writes', () => {
  it('create: UUIDv4 replay (same actor+facts), changed facts/actor 409, invalid 400, strict period, future 400, teacher/category 409', async () => {
    const key = uuid(), a = await ok(create(facts(), 'admin', key)), stable = await business();
    expect(await ok(create(facts(), 'admin', key))).toEqual(a);expect(await business()).toEqual(stable);
    for (const change of [{ amount: 1001 }, { currency: 'EGP' }, { period_start: '2026-10-02' }, { teacher_id: otherTeacher }]) await expectError(snapshot, () => create(facts(change), 'admin', key), 409, 'conflict');
    await expectError(snapshot, () => create(facts(), 'owner', key), 409, 'conflict', 'payroll replay differs');
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    for (const change of [{ amount: 0 }, { amount: -1 }, { amount: 2.5 }, { currency: 'EUR' }, { period_end: '2026-10-01' }, { period_end: '2026-09-30' }, { period_end: future }, { extra: 1 }])
      await expectError(snapshot, () => create(facts(change)), 400, 'validation');
    await expectError(snapshot, () => create(facts(), 'admin', 'bad'), 400, 'validation');
    await expectError(snapshot, () => create(facts({ teacher_id: ulid() })), 409, 'conflict');
    await expectError(snapshot, () => create(facts({ category_code: 'tuition' })), 409, 'conflict');
    const k2 = uuid(), rs = await Promise.all([create(facts({ amount: 3 }), 'admin', k2), create(facts({ amount: 3 }), 'admin', k2)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM payroll_documents').first('n')).toBe(2);
  });
  it('revise: path/body binding, no-op same version, +1 on change, strict period, stale 409', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('PATCH', pp(id), { role: 'admin', body: { payroll_id: ulid(), expected_version: 1, payroll: facts() } }), 400, 'validation');
    await expectError(snapshot, () => http('PATCH', pp(id), { role: 'admin', body: { payroll_id: id, expected_version: 1, payroll: facts({ period_end: '2026-10-01' }) } }), 400, 'validation');
    expect(await ok(http('PATCH', pp(id), { role: 'admin', body: { payroll_id: id, expected_version: 1, payroll: facts() } }))).toEqual({ payroll_id: id, version: 1 });
    expect(await ok(http('PATCH', pp(id), { role: 'admin', body: { payroll_id: id, expected_version: 1, payroll: facts({ amount: 9 }) } }))).toEqual({ payroll_id: id, version: 2 });
    await expectError(snapshot, () => http('PATCH', pp(id), { role: 'admin', body: { payroll_id: id, expected_version: 1, payroll: facts({ amount: 8 }) } }), 409, 'conflict');
  });
  it('confirm: deferral null only, source disabled 409, posts Dr expense/Cr salary_payable once, replay, closed 409, concurrent single journal', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('POST', pp(id, 'confirm'), { role: 'owner', body: { payroll_id: id, expected_version: 1, deferral_reason: 'late_salary' } }), 400, 'validation');
    await expectError(snapshot, () => confirm(id), 409, 'conflict');
    await setSource('payroll_accrual', true); await setSource('payroll_payment', true);
    const r = await ok<{ journal_id: string }>(confirm(id)), stable = await business();
    expect(r).toEqual({ payroll_id: id, version: 2, journal_id: expect.any(String) });
    expect(await ok(confirm(id))).toEqual(r);expect(await business()).toEqual(stable);
    const lines = (await env.DB.prepare('SELECT a.code,l.debit,l.credit FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=?1 ORDER BY l.debit DESC').bind(r.journal_id).all()).results;
    expect(lines).toEqual([{ code: 'teacher_pay', debit: 1000, credit: 0 }, { code: 'salary_payable', debit: 0, credit: 1000 }]);
    await expectError(snapshot, () => http('POST', pp(id, 'cancel'), { role: 'admin', body: { payroll_id: id, expected_version: 2, reason_code: 'duplicate' } }), 409, 'conflict');
    const a = await draft({ teacher_id: otherTeacher }), b = await draft({ teacher_id: otherTeacher, period_start: '2026-10-15', period_end: '2026-10-20' });
    const rs = await Promise.all([confirm(a), confirm(b)]);
    expect(rs.map((x) => x.status).sort()).toEqual([200, 409]);
    const c = await draft({ teacher_id: otherTeacher, period_start: '2026-09-01', period_end: '2026-09-30' });
    await closeMonth('2026-09');
    await expectError(snapshot, () => confirm(c), 409, 'conflict');
  });
  it('cancel: approved reason only, version+1, no journal', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('POST', pp(id, 'cancel'), { role: 'admin', body: { payroll_id: id, expected_version: 1, reason_code: 'expense_cancelled' } }), 400, 'validation');
    expect(await ok(http('POST', pp(id, 'cancel'), { role: 'admin', body: { payroll_id: id, expected_version: 1, reason_code: 'incorrect_calculation' } }))).toEqual({ payroll_id: id, version: 2 });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM journal_entries').first('n')).toBe(0);
  });
});

describe('PAY-02 teacher own (dedicated service, no ledgerAuth)', () => {
  it('own confirmed/voided only; never drafts/cancelled or another teacher; cursor spoof cannot leak', async () => {
    await setSource('payroll_accrual', true); await setSource('payroll_payment', true);
    const mine = await draft(), mineDraft = await draft({ period_start: '2026-11-01', period_end: '2026-11-05' }), theirs = await draft({ teacher_id: otherTeacher });
    await ok(confirm(mine));await ok(confirm(theirs));
    const r = await ok<{ rows: { payroll_id: string; teacher_id: string }[]; next_cursor: null }>(http('GET', '/billing/payroll/mine?limit=25', { role: 'teacher' }));
    expect(r.rows.map((x) => x.payroll_id)).toEqual([mine]);expect(r.next_cursor).toBeNull();
    expect(r.rows.every((x) => x.teacher_id === teacherId)).toBe(true);
    expect((await ok<typeof r>(http('GET', '/billing/payroll/mine?cursor=' + ulid(), { role: 'teacher' }))).rows.map((x) => x.payroll_id)).not.toContain(theirs);
    expect(mineDraft).toBeTruthy();
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine?teacher_id=' + otherTeacher, { role: 'teacher' }), 400, 'validation');
  });
  it('teacher cannot use admin routes; missing/disabled link 404; inactive user or open suspension 403; other roles 403', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('GET', pp(id), { role: 'teacher' }), 403, 'forbidden');
    await expectError(snapshot, () => http('GET', '/billing/payroll', { role: 'teacher' }), 403, 'forbidden');
    for (const role of ['owner', 'admin', 'sales', 'marketing', 'coordinator'] as const) await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role }), 403, 'forbidden');
    await run('UPDATE teachers SET active=0 WHERE id=?1', teacherId);
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'teacher' }), 404, 'not_found');
    await run('UPDATE teachers SET active=1,user_id=NULL WHERE id=?1', teacherId);
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'teacher' }), 404, 'not_found');
    await run('UPDATE teachers SET user_id=?2 WHERE id=?1', teacherId, 'u_teacher');
    await run('UPDATE users SET active=0 WHERE id=?1', 'u_teacher');
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'teacher' }), 403, 'forbidden');
    await run('UPDATE users SET active=1 WHERE id=?1', 'u_teacher');
    await run('INSERT INTO teacher_suspensions(id,teacher_id,user_id,suspended_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?4,?4)', ulid(), teacherId, 'u_teacher', at);
    await expectError(snapshot, () => http('GET', '/billing/payroll/mine', { role: 'teacher' }), 403, 'forbidden');
  });
});

// قرار ٧ ديسمبر ٢٠٢٦ (بند أحمد ٣): السجل كان من غير إجماليات. الإجماليات بقت من السيرفر، بنفس فلتر القايمة،
// لكل عملة: معتمد/مدفوع/متبقي/مسودة/ملغي. مش جمع في الواجهة — الواجهة بتقرا صفحة واحدة بس.
describe('payroll totals per currency', () => {
  const pay = (id: string, amount: number, currency = 'USD') => http('POST', pp(id, 'payments'), { role: 'admin', body: { payroll_id: id, currency, amount, payment_date: '2026-11-05', idempotency_key: uuid() } });
  const cancel = (id: string) => http('POST', pp(id, 'cancel'), { role: 'admin', body: { payroll_id: id, expected_version: 1, reason_code: 'duplicate' } });
  it('counts confirmed/paid/outstanding/draft/cancelled separately for each currency', async () => {
    await setSource('payroll_accrual', true); await setSource('payroll_payment', true);
    // فترة مختلفة لكل مستند: الاعتماد بيرفض التداخل مع استحقاق معتمد لنفس المدرس، حتى لو العملة مختلفة.
    const usdConfirmed = await draft({ amount: 1000, currency: 'USD', period_start: '2026-06-01', period_end: '2026-06-30' });
    const usdDraft = await draft({ amount: 500, currency: 'USD', period_start: '2026-07-01', period_end: '2026-07-31' });
    const egpConfirmed = await draft({ amount: 2000, currency: 'EGP', period_start: '2026-08-01', period_end: '2026-08-31' });
    const egpCancelled = await draft({ amount: 300, currency: 'EGP', period_start: '2026-09-01', period_end: '2026-09-30' });
    await ok(confirm(usdConfirmed)); await ok(confirm(egpConfirmed));
    await ok(pay(usdConfirmed, 400)); await ok(cancel(egpCancelled));
    const page = await ok<{ totals: { currency: string; confirmed: number; paid: number; outstanding: number; draft: number; cancelled: number; voided: number }[] }>(http('GET', '/billing/payroll?limit=25', { role: 'admin' }));
    expect(page.totals).toEqual([
      { currency: 'EGP', confirmed: 2000, paid: 0, outstanding: 2000, draft: 0, cancelled: 300, voided: 0 },
      { currency: 'USD', confirmed: 1000, paid: 400, outstanding: 600, draft: 500, cancelled: 0, voided: 0 },
    ]);
    // صفحة صغيرة: نفس الإجماليات، لأنها مش مربوطة بالصفحة المفتوحة.
    const first = await ok<{ totals: unknown[] }>(http('GET', '/billing/payroll?limit=1', { role: 'admin' }));
    expect(first.totals).toEqual(page.totals);
    void usdDraft;
  });
});
