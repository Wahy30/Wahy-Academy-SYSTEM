// Gemini second opinion D6 (verified at tip): the 0109/0112 maker-checker subqueries (prev row version-1 with a
// specific status) could only be bypassed if versions could skip, the previous row could carry another status, or the
// actor could be NULL/empty — and 0041's version/transition/actor triggers already refuse all three. This file proves
// each anomaly write is rejected, so the NULL-subquery bypass is unreachable. Fictional fixtures only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { cairoToday } from '../src/shared/time';
import { resetFamilies } from './support/families-harness';
import { http, ok, snapshotOf, businessOf, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';
import { ulid } from '../src/shared/ulid';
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
const facts = () => ({ category_code: 'software', currency: 'USD', amount: 1000, expense_date: today(), payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null });
async function confirmed() {
  await setSource('expense', true);
  const id = (await ok<{ expense_id: string }>(http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts(), idempotency_key: uuid() } }))).expense_id;
  const c = await ok<{ version: number }>(http('POST', `/billing/expenses/${id}/confirm`, { role: 'owner', body: { expense_id: id, expected_version: 1, deferral_reason: null } }));
  return { id, version: c.version };
}
const hist = (id: string, version: number, status: string, actor: string | null) =>
  env.DB.prepare("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,'software','USD',1000,?5,'software_provider','software_subscription',NULL,NULL,NULL,?6,NULL,?7,?8)")
    .bind(ulid(), id, version, status, today(), today(), new Date().toISOString(), actor).run();
describe('D6: maker-checker NULL-subquery bypass is unreachable', () => {
  it('refuses a confirm row with NULL actor', async () => {
    const { id, version } = await confirmed(); const before = await business();
    await expect(hist(id, version + 1, 'confirmed', null)).rejects.toThrow(/billing_expense_(immutable|conflict|actor_forbidden)/);
    expect(await business()).toEqual(before);
  });
  it('refuses a void row with NULL actor (legit transition)', async () => {
    const { id, version } = await confirmed(); const before = await business();
    await expect(hist(id, version + 1, 'voided', null)).rejects.toThrow(/billing_expense_(immutable|conflict|actor_forbidden)/);
    expect(await business()).toEqual(before);
  });
  it('refuses a version skip (void at version 9)', async () => {
    const { id } = await confirmed(); const before = await business();
    await expect(hist(id, 9, 'voided', 'user:u_admin')).rejects.toThrow(/billing_expense_(immutable|conflict|actor_forbidden)/);
    expect(await business()).toEqual(before);
  });
  it('refuses a status anomaly (confirm after confirm, prev row not draft)', async () => {
    const { id, version } = await confirmed(); const before = await business();
    await expect(hist(id, version + 1, 'confirmed', 'user:u_owner2')).rejects.toThrow(/billing_expense_(immutable|conflict|actor_forbidden)/); // مؤكد تاني مش هو المنشئ: maker-checker بيعدّي وحارس الحالة بيرفض
    expect(await business()).toEqual(before);
  });
});
