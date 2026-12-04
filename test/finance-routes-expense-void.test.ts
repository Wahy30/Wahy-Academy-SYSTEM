// QA-I33 (S3): a confirmed expense had no undo route. Void = reversing journal with reason; original stays visible.
// Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { cairoToday } from '../src/shared/time';
import { resetFamilies } from './support/families-harness';
import { http, ok, expectError, snapshotOf, businessOf, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';

const tables = ['expenses', 'expense_history', 'expense_payments', 'period_lock_actions'];
const snapshot = snapshotOf(tables), business = businessOf(tables);
async function cleanup() {
  const t = ['expense_payments', 'expense_history', 'expenses'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('expense', false); await setSource('journal_reversal', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);
const today = () => cairoToday(new Date());
const facts = (over: Record<string, unknown> = {}) => ({ category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null, ...over });
const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');
async function confirmed() {
  await setSource('expense', true);
  const id = (await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts(), idempotency_key: uuid() } }))).expense_id;
  const c = await ok<{ version: number; journal_id: string }>(http('POST', e(id, 'confirm'), { role: 'owner', body: { expense_id: id, expected_version: 1, deferral_reason: null } }));
  return { id, version: c.version, journal_id: c.journal_id };
}
describe('QA-I33: void a confirmed expense with a reason (reversing entry)', () => {
  it('voids with a reversing journal, replays exactly, and the original stays visible', async () => {
    const { id, version, journal_id } = await confirmed();
    await setSource('journal_reversal', true);
    const r = await ok<{ version: number; journal_id: string }>(http('POST', e(id, 'void'), { role: 'admin', body: { expense_id: id, expected_version: version, reason_code: 'correction' } }));
    expect(r.version).toBe(version + 1);
    const rev = await env.DB.prepare('SELECT reversal_of,posting_kind,currency FROM journal_entries WHERE id=?1').bind(r.journal_id).first<{ reversal_of: string | null; posting_kind: string; currency: string }>();
    expect(rev).toMatchObject({ reversal_of: journal_id, posting_kind: 'reverse', currency: 'USD' });
    const orig = (await env.DB.prepare('SELECT account_id,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(journal_id).all<{ account_id: string; debit: number; credit: number }>()).results;
    const back = (await env.DB.prepare('SELECT account_id,debit,credit,reverses_line_id FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(r.journal_id).all<{ account_id: string; debit: number; credit: number; reverses_line_id: string | null }>()).results;
    // ULID line ids share a millisecond across the two entries, so id order is not stable; compare as sets.
    const shape = (rows: { account_id: string; debit: number; credit: number }[]) => rows.map((l) => `${l.account_id}:${l.debit}:${l.credit}`).sort();
    expect(shape(back)).toEqual(shape(orig.map((l) => ({ account_id: l.account_id, debit: l.credit, credit: l.debit }))));
    const view = await ok<{ expense: { status: string; journal_id: string | null } }>(http('GET', e(id), { role: 'admin' }));
    expect(view.expense.status).toBe('voided');
    const stable = await business();
    expect(await ok(http('POST', e(id, 'void'), { role: 'admin', body: { expense_id: id, expected_version: version, reason_code: 'correction' } }))).toEqual(r);
    expect(await business()).toEqual(stable);
    await expectError(snapshot, () => http('POST', e(id, 'void'), { role: 'admin', body: { expense_id: id, expected_version: version, reason_code: 'not_a_reason' } }), 409, 'conflict');
  });
  it('cancel or revise of a confirmed expense names the void path instead of a misleading draft message', async () => {
    const { id, version } = await confirmed();
    const c = await http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: version, reason_code: 'correction' } });
    expect(c.status).toBe(409); expect(((await c.json()) as {error:{reason?:string}}).error.reason).toBe('invalid_state'); // السبب بالاسم، مش كلمة تقنية
    const p = await http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expected_version: version, expense: facts({ amount: 2000 }) } });
    expect(p.status).toBe(409); expect(((await p.json()) as {error:{reason?:string}}).error.reason).toBe('invalid_state');
  });
  it('a draft expense cannot be voided, and sales cannot void', async () => {
    await setSource('expense', true);
    const id = (await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts(), idempotency_key: uuid() } }))).expense_id;
    await expectError(snapshot, () => http('POST', e(id, 'void'), { role: 'admin', body: { expense_id: id, expected_version: 1, reason_code: 'correction' } }), 409, 'conflict');
    const { id: cid, version } = await confirmed();
    expect((await http('POST', e(cid, 'void'), { role: 'sales', body: { expense_id: cid, expected_version: version, reason_code: 'correction' } })).status).toBe(403);
  });
});
