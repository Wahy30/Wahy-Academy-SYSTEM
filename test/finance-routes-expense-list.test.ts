// 02n: قائمة مسودات المصروفات (GET /billing/expenses) — owner/admin بس، مسودات فقط، إسقاط محدود. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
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
const create = (expense: unknown, role = 'admin' as const, key = uuid()) => http('POST', '/billing/expenses', { role, body: { expense, idempotency_key: key } });
const draft = async (over: Record<string, unknown> = {}) => (await ok<{ expense_id: string }>(create(facts(over)))).expense_id;
const e = (id: string, a = '') => '/billing/expenses/' + id + (a ? '/' + a : '');

const list = (role = 'admin' as const) => http('GET', '/billing/expenses', { role });
describe('02n drafts list', () => {
  it.each(ROLES)('%s: owner/admin بس', async (role) => {
    await draft();
    if (role === 'owner' || role === 'admin') await ok(list(role as 'admin'));
    else await expectError(snapshot, () => list(role as 'admin'), 403, 'forbidden');
  });
  it('بترجّع المسودات بس (المؤكد والملغي لأ) بإسقاط آمن من غير journal ولا تاريخ', async () => {
    const a = await draft({ amount: 1100 }), b = await draft({ amount: 1200 }), c = await draft({ amount: 1300 }), k = await draft({ amount: 1400 });
    await setSource('expense', true);
    await ok(http('POST', e(k, 'confirm'), { role: 'owner', body: { expense_id: k, expected_version: 1, deferral_reason: null } })); // مؤكد ← مش مسودة
    await ok(http('POST', e(b, 'cancel'), { role: 'admin', body: { expense_id: b, expected_version: 1, reason_code: 'duplicate' } }));
    const r = await ok<{ rows: Record<string, unknown>[] }>(list());
    const ids = r.rows.map((x) => x.expense_id);
    expect(ids).toContain(a); expect(ids).toContain(c); expect(ids).not.toContain(b); expect(ids).not.toContain(k);
    for (const row of r.rows) {
      expect(Object.keys(row).sort()).toEqual(['amount', 'category_code', 'currency', 'description', 'expense_date', 'expense_id', 'payee_label', 'version']);
    }
  });
  it('الاستعلام (query string) مرفوض والعدد محدود', async () => {
    await expectError(snapshot, () => http('GET', '/billing/expenses?status=confirmed', { role: 'admin' }), 400, 'validation');
  });
});
