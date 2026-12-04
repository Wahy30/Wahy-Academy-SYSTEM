// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures only. Gemini review finding 2 on int-31: a stale expected_version on confirm must be a clean 409 with no write.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { cairoToday } from '../src/shared/time';
import { createAdSpendAccount } from '../src/modules/billing/ad-spend';
import { resetFamilies } from './support/families-harness';
import { ROLES, http, ok, expectError, run, snapshotOf, businessOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid, sctx } from './support/finance-routes';

const tables = ['expenses', 'expense_history', 'expense_payments', 'ad_spend_accounts', 'ad_spend_account_history', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_postings', 'period_lock_actions'];
const snapshot = snapshotOf(tables), business = businessOf(tables);
async function cleanup() {
  const t = ['expense_payments', 'expense_history', 'expenses', 'ad_spend_postings', 'ad_spend_entries', 'ad_spend_observations', 'ad_spend_account_history', 'ad_spend_accounts'];
  await wipe([...LEDGER_GUARDS, ...t.map((x) => 'billing_' + x + '_no_delete')], [...t, 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks']);
  await setSource('expense', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);
const today = () => cairoToday(new Date());
const facts = (over: Record<string, unknown> = {}) => ({ category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null, ...over });
const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');
describe('expense confirm with a stale version', () => {
  it('confirm at an old version after a revise = 409, nothing written; the current version then confirms once', async () => {
    await setSource('expense', true);
    const id = (await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts(), idempotency_key: uuid() } }))).expense_id;
    await ok(http('PATCH', e(id), { role: 'admin', body: { expense_id: id, expected_version: 1, expense: facts({ amount: 2000 }) } }));
    await expectError(snapshot, () => http('POST', e(id, 'confirm'), { role: 'admin', body: { expense_id: id, expected_version: 1, deferral_reason: null } }), 409, 'conflict');
    const r = await ok<{ version: number; journal_id: string }>(http('POST', e(id, 'confirm'), { role: 'owner', body: { expense_id: id, expected_version: 2, deferral_reason: null } }));
    expect(r.version).toBe(3);
    const stable = await business();
    expect(await ok(http('POST', e(id, 'confirm'), { role: 'owner', body: { expense_id: id, expected_version: 2, deferral_reason: null } }))).toEqual(r);
    expect(await business()).toEqual(stable);
  });
});
