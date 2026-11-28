// Finance routes pilot — review tests for group B (expense / manual ad spend). Tests only; fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Authorization } from '../src/contracts/api';
import type { Permission } from '../src/contracts/permissions';
import { ulid } from '../src/shared/ulid';
import { cairoToday } from '../src/shared/time';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { createAdSpendAccount } from '../src/modules/billing/ad-spend';
import { GATES, assertGate, gateCtx } from '../src/modules/billing/finance-auth';
import { manualAdSpend } from '../src/modules/billing/finance-expense';
import { resetFamilies } from './support/families-harness';
import { http, ok, expectError, snapshotOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid, sctx, user } from './support/finance-routes';

const tables = ['expenses', 'expense_history', 'ad_spend_accounts', 'ad_spend_account_history', 'ad_spend_entries', 'period_lock_actions'];
const snapshot = snapshotOf(tables);
async function cleanup() {
  const t = ['expense_payments', 'expense_history', 'expenses', 'ad_spend_postings', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_account_history', 'ad_spend_accounts'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('expense', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);
const today = () => cairoToday(new Date());
const all = () => 'all';
const auth = (role: 'owner' | 'admin' | 'marketing', permission: Permission): Authorization => ({ principal: user(role), permission, scope: 'all' });
const fakeC = (a: Authorization) => ({ var: { auth: a, tx: new TxImpl({ db: env.DB, module: def, actor: `user:${(a.principal as { userId: string }).userId}` }) }, env: { DB: env.DB } }) as never;

describe('AD-02 owner-only: each layer alone denies admin/marketing', () => {
  it('roles layer alone: admin with every grant is denied by GATES.A.roles', () => {
    expect(() => assertGate(GATES.A, auth('admin', 'adSpend.manage'), all)).toThrow('ledger administration required');
    expect(assertGate(GATES.A, auth('owner', 'adSpend.manage'), all)).toMatchObject({ role: 'owner' });
  });
  it('grants layer alone: owner lacking only adSpend.manage is denied', () => {
    expect(() => assertGate(GATES.A, auth('owner', 'adSpend.manage'), (_r, g) => g === 'adSpend.manage' ? null : 'all')).toThrow('ledger administration required');
  });
  it('ownerOnly layer alone: with roles widened to admin and all grants, ledgerAuth(ownerOnly) still denies admin', async () => {
    const widened = { ...GATES.A, roles: ['owner', 'admin'] as ('owner' | 'admin')[] };
    expect(GATES.A.ownerOnly).toBe(true);
    await expect(gateCtx(fakeC(auth('admin', 'adSpend.manage')), widened, all)).rejects.toMatchObject({ code: 'forbidden', message: 'ledger administration required' });
    await expect(gateCtx(fakeC(auth('admin', 'adSpend.manage')), { ...widened, ownerOnly: false }, all)).resolves.toBeTruthy();
  });
  it('marketing (holds adSpend.manage) is denied by the grants layer (no billing.recordPayment)', () => {
    expect(() => assertGate(GATES.A, auth('marketing', 'adSpend.manage'))).toThrow('ledger administration required');
  });
});

describe('AD-02 in-batch period-lock race', () => {
  it('period locked between the read check and the batch = 409, nothing written', async () => {
    const a = (await createAdSpendAccount(sctx(), { platform: 'meta', platform_account_id: 'fake_' + ulid(), currency: 'USD', sync_start_date: null, active: true })).account_id;
    await closeMonth();
    const lockSql = 'SELECT 1 FROM ledger_effective_period_locks WHERE period=?1';
    const db = new Proxy(env.DB, { get(t, k) {
      if (k === 'prepare') return (q: string) => q === lockSql ? { bind: () => ({ first: async () => null }) } : t.prepare(q);
      const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v;
    } }) as D1Database;
    const before = await snapshot(), ctx = { ...sctx(user('owner')), db };
    await expect(manualAdSpend(ctx, { account_id: a, day: today(), campaign_key: 'account', currency: 'USD', amount: 100, kind: 'base', reason_code: null, idempotency_key: uuid() })).rejects.toMatchObject({ code: 'conflict' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('EXP strict bodies and gate', () => {
  const facts = { category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null };
  const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');
  const draft = async () => (await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts, idempotency_key: uuid() } }))).expense_id;
  it('confirm: missing body expense_id = 400 (bindId required), mismatched = 400, extra key = 400', async () => {
    const id = await draft();await setSource('expense', true);
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { expected_version: 1, deferral_reason: null } }), 400, 'validation', 'expense_id required');
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { expense_id: ulid(), expected_version: 1, deferral_reason: null } }), 400, 'validation', 'path and body id differ');
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { expense_id: id, expected_version: 1, deferral_reason: null, extra: 1 } }), 400, 'validation', 'invalid expense request fields');
  });
  it('only() is exact-key on create, revise and cancel (extra or missing key = 400)', async () => {
    const id = await draft();
    await expectError(snapshot, () => http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts } }), 400, 'validation', 'invalid expense request fields');
    await expectError(snapshot, () => http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts, idempotency_key: uuid(), x: 1 } }), 400, 'validation', 'invalid expense request fields');
    await expectError(snapshot, () => http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expense: facts } }), 400, 'validation', 'invalid expense request fields');
    await expectError(snapshot, () => http('POST', e(id, 'cancel'), { role: 'admin', body: { expense_id: id, expected_version: 1 } }), 400, 'validation', 'invalid expense request fields');
    await expectError(snapshot, () => http('POST', e(id, 'cancel'), { role: 'admin', body: { expected_version: 1, reason_code: 'duplicate' } }), 400, 'validation', 'expense_id required');
  });
  it('gate E dropping billing.read alone denies', () => {
    expect(() => assertGate(GATES.E, auth('admin', 'billing.recordPayment'), (_r, g) => g === 'billing.read' ? null : 'all')).toThrow('ledger administration required');
    expect(GATES.E.grants).toEqual(['billing.read', 'billing.recordPayment']);
    expect(GATES.E.route).toEqual(['billing.recordPayment']);
  });
});
