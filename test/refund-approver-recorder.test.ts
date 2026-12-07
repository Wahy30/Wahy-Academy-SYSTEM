// ثغرة المراجعة (7 ديسمبر 2026): مفيش فحص على `payments.created_by` في مسار المرتجعات.
// القاعدة: المعتمد ≠ مسجّل الدفعة، والمعتمد ≠ مقدّم الطلب (المستفيد من التنفيذ)، والمنفّذ ≠ المعتمد.
// بيانات وهمية فقط.
import { env } from 'cloudflare:test';
import { beforeAll, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record, type Ctx } from '../src/modules/billing/service';
import { createRefundApproval, recordRefund, REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

const at = '2026-01-15T12:00:00.000Z', now = new Date(at);
type U = Principal & { kind: 'user' };
const owner: U = { kind: 'user', userId: 'u_owner', role: 'owner' };
const admin: U = { kind: 'user', userId: 'u_admin', role: 'admin' };
const owner2: U = { kind: 'user', userId: 'u_owner2', role: 'owner' };
function ctx(p: U = owner): Ctx {
  return { db: env.DB, now, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: `user:${p.userId}`, now: () => now }) };
}
const stmt = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
beforeAll(resetFamilies, 120000);
async function setup() {
  for (const s of ['invoice', 'payment', 'refund', 'journal_reversal']) {
    const r = await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1', s).first<{ active: number; updated_at: string }>();
    if (!r) throw Error('missing source');
    if (!r.active) await setFinancialSourceActive(ctx(), { source_type: s, active: true, expected_updated_at: r.updated_at });
  }
  if (!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL', REFUND_ENABLE_KEY).first()))
    await stmt('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)', ulid(), REFUND_ENABLE_KEY, 'true', at).run();
}
/** دفعة مسجّلة بموظف معيّن على فاتورة واحدة، عشان نشوف مين يقدر يعتمد ردّها. */
async function paymentRecordedBy(p: U) {
  const f = (await createCard('+1214556' + String(Math.floor(Math.random() * 9000) + 1000))).family.id, invoice = ulid();
  await stmt("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)", invoice, f, at).run();
  const pay = await record(ctx(p), { family_id: f, amount: 1000, currency: 'USD', paid_at: at, idempotency_key: crypto.randomUUID(), allocations: [{ invoice_id: invoice, amount: 1000 }] });
  const a = await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1', pay.payment_id).first<{ id: string }>();
  return { paymentId: pay.payment_id, allocationId: a!.id };
}
const ask = async (paymentId: string, allocationId: string, approver: Principal & { kind: 'user' }, requester: string, amount = 400) => {
  const idempotency_key = crypto.randomUUID();
  const r = await createRefundApproval(ctx(approver), { payment_id: paymentId, amount, currency: 'USD', reason_code: 'service_cancelled', requester_user_id: requester, idempotency_key, allocations: [{ allocation_id: allocationId, amount }] });
  return { ...r, idempotency_key };
};

it('اللي سجّل الدفعة ميعتمدش ردّها — maker_checker برسالة صريحة', async () => {
  await setup();
  const { paymentId, allocationId } = await paymentRecordedBy(owner);
  await expect(ask(paymentId, allocationId, owner, 'u_admin')).rejects.toMatchObject({ code: 'forbidden', reasonCode: 'maker_checker' });
  // ومفيش موافقة اتكتبت أصلًا
  expect((await stmt('SELECT COUNT(*) n FROM refund_approvals WHERE payment_id=?1', paymentId).first<{ n: number }>())!.n).toBe(0);
});

it('معتمد تاني ومنفّذ تالت — مسموح، ومحدش فيهم هو مسجّل الدفعة', async () => {
  await setup();
  const { paymentId, allocationId } = await paymentRecordedBy(admin);
  const approval = await ask(paymentId, allocationId, owner, 'u_owner2');
  const r = await recordRefund(ctx(owner2), { approval_id: approval.approval_id, idempotency_key: approval.idempotency_key });
  expect(typeof r.refund_id).toBe('string');
  const row = await stmt('SELECT created_by FROM refunds WHERE id=?1', r.refund_id).first<{ created_by: string }>();
  expect(row!.created_by).toBe('user:u_owner2');
});

it('المنفّذ كمان ميعملش التنفيذ لو هو مسجّل الدفعة', async () => {
  await setup();
  const { paymentId, allocationId } = await paymentRecordedBy(owner);
  const approval = await ask(paymentId, allocationId, admin, 'u_owner');
  await expect(recordRefund(ctx(owner), { approval_id: approval.approval_id, idempotency_key: approval.idempotency_key })).rejects.toMatchObject({ reasonCode: 'maker_checker' });
});
