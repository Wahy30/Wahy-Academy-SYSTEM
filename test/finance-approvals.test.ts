// قرار الأغلبية 6 ديسمبر 2026 (قرار 3 و4): حد المالك بالجنيه، السعر المثبّت، وشروط اعتماد الإدارة.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { approveWithinLimit, decideApproval, egpEquivalent, listApprovals, ownerApprovalLimitMinor, stageApprovalRequest } from '../src/modules/billing/finance-approvals';

const at = '2026-01-15T12:00:00.000Z', now = new Date(at), day = '2026-01-14';
const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' };
const admin2: Principal = { kind: 'user', userId: 'u_admin2', role: 'admin' };
function ctx(p: Principal = admin): Ctx { return { db: env.DB, now, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: p.kind === 'user' ? `user:${p.userId}` : `service:${p.tokenId}`, now: () => now }) }; }
const op = () => ulid();
async function setLimit(egp: number) {
  await env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at,deleted_at) VALUES(?1,'finance.owner_approval_limit_egp',?2,?3,?3,NULL) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at, deleted_at=NULL").bind(ulid(), String(egp), at).run();
}
async function setRate(rate: number, date = '2026-01-01') {
  await env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,?5,'user:u_owner')").bind(ulid(), date, rate, ulid(), at).run();
}
async function cleanup() {
  const db = env.DB, names = ['finance_approvals_no_delete', 'finance_approvals_no_update', 'finance_approval_requests_no_delete', 'finance_approval_requests_no_update', 'billing_exchange_rates_no_delete', 'billing_exchange_rates_no_update'];
  const defs = await Promise.all(names.map(n => db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{ sql: string }>()));
  await db.batch([...names.map(n => db.prepare('DROP TRIGGER ' + n)), db.prepare('DELETE FROM finance_approvals'), db.prepare('DELETE FROM finance_approval_requests'),
    db.prepare("DELETE FROM settings WHERE key='finance.owner_approval_limit_egp'"), db.prepare("DELETE FROM exchange_rates"),
    ...defs.filter(d => !!d?.sql).map(d => db.prepare(d!.sql))]);
}
beforeEach(cleanup); afterEach(cleanup);

describe('owner approval limit', () => {
  it('defaults to 5000 EGP and turns the limit into piasters', async () => {
    expect(await ownerApprovalLimitMinor(env.DB)).toBe(500000);
    await setLimit(7000);
    expect(await ownerApprovalLimitMinor(env.DB)).toBe(700000);
  });
  it('converts USD with the pinned rate and refuses when no rate exists', async () => {
    await expect(egpEquivalent(env.DB, 'USD', 10000, day)).rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('مفيش سعر صرف مثبت') });
    await setRate(50000000); // 50 جنيه للدولار
    expect(await egpEquivalent(env.DB, 'USD', 10000, day)).toEqual({ amount_egp_minor: 500000, egp_rate_scaled: 50000000 });
    expect(await egpEquivalent(env.DB, 'EGP', 12345, day)).toEqual({ amount_egp_minor: 12345, egp_rate_scaled: null });
  });
  it('requires the owner above the limit and allows the admin at or below it', async () => {
    const above = await stageApprovalRequest(ctx(admin), { operation_type: 'payroll', operation_id: op(), operation_version: 1, currency: 'EGP', amount_minor: 500001, prepared_by: 'user:u_admin2' });
    const atLimit = await stageApprovalRequest(ctx(admin), { operation_type: 'payroll', operation_id: op(), operation_version: 1, currency: 'EGP', amount_minor: 500000, prepared_by: 'user:u_admin2' });
    expect(above.required_role).toBe('owner');
    expect(atLimit.required_role).toBe('admin');
  });
});

describe('who may approve', () => {
  const request = async (amount: number, prepared = 'user:u_owner') => { const c = ctx(admin); const r = await stageApprovalRequest(c, { operation_type: 'expense', operation_id: op(), operation_version: 1, currency: 'EGP', amount_minor: amount, prepared_by: prepared }); await c.tx.commit(); return r; };
  it('the admin approves at or below the limit with a written reason and is recorded', async () => {
    const r = await request(400000);
    const c = ctx(admin);
    const out = await decideApproval(c, { request_id: r.id, decision: 'approved', reason_text: 'مراجعة المحاسب خلصت' });
    await c.tx.commit();
    const list = await listApprovals(ctx(owner));
    const row = list.rows.find((x) => x.request_id === r.id)!;
    expect(row).toMatchObject({ decision: 'approved', decided_by: 'user:u_admin', reason_text: 'مراجعة المحاسب خلصت', required_role: 'admin' });
    expect(out.decision).toBe('approved');
  });
  it('refuses an admin above the limit, an admin approving what they prepared, and a missing reason', async () => {
    const big = await request(600000);
    await expect(decideApproval(ctx(admin), { request_id: big.id, decision: 'approved', reason_text: 'سبب كافي' })).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('حد المالك') });
    const own = await request(100000, 'user:u_admin');
    await expect(decideApproval(ctx(admin), { request_id: own.id, decision: 'approved', reason_text: 'سبب كافي' })).rejects.toMatchObject({ code: 'forbidden', reasonCode: 'maker_checker' });
    const plain = await request(100000);
    await expect(decideApproval(ctx(admin), { request_id: plain.id, decision: 'approved', reason_text: '' })).rejects.toMatchObject({ code: 'validation' });
    // المالك بيعتمد اللي فوق الحد.
    const c = ctx(owner);
    expect((await decideApproval(c, { request_id: big.id, decision: 'approved' })).decision).toBe('approved');
    await c.tx.commit();
  });
  it('accepts one decision per request only and keeps the record append-only', async () => {
    const r = await request(200000, 'user:u_admin');
    const c = ctx(admin2);
    await decideApproval(c, { request_id: r.id, decision: 'approved', reason_text: 'تمت المراجعة' });
    await c.tx.commit();
    await expect(decideApproval(ctx(owner), { request_id: r.id, decision: 'approved' })).rejects.toMatchObject({ code: 'conflict' });
    await expect(env.DB.prepare('DELETE FROM finance_approvals').run()).rejects.toThrow(/finance_approval_immutable/);
    await expect(env.DB.prepare("UPDATE finance_approval_requests SET amount_minor=1").run()).rejects.toThrow(/finance_approval_immutable/);
  });
  it('approveWithinLimit records the request and the approval in one transaction', async () => {
    const c = ctx(admin);
    const out = await approveWithinLimit(c, { operation_type: 'credit_note', operation_id: op(), operation_version: 2, currency: 'EGP', amount_minor: 250000, prepared_by: 'user:u_admin2', reason_text: 'إشعار دائن مراجع' });
    await c.tx.commit();
    expect(out.decision).toBe('approved');
    expect(out.request.required_role).toBe('admin');
  });
});
