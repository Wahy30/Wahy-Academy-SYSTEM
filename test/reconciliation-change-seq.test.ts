// قرار الأب ٧ ديسمبر ٢٠٢٦: أي كتابة على مستند مصدر لازم تحرّك عدّاد التغيير (`reconciliation.change_seq`)
// اللي بيخلّي جدول بنود المطابقة يعيد حساب نفسه. من غير التست ده، أول مسار جديد بيفوّت العدّاد
// والعيب بيرجع بصمت (الجدول القديم = عدّاد صفر = إقفال فترة فيها بنود).
// المسارات الأربعة اللي بتكتب مصادر: فاتورة، دفعة، مرتجع، مصروف — كلهم من مسار الخدمة،
// من غير أي نداء صريح لإعادة الحساب، فالتست بيقيس الهوك نفسه مش استدعاء يدوي.
import { beforeAll, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, ctx, stmt, invoice, receipt, active, refundGate, owner } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createExpense } from '../src/modules/billing/expenses';
import { createRefundApproval, recordRefund } from '../src/modules/billing/refunds';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';

const owner2: Principal = { kind: 'user', userId: 'u_owner2', role: 'owner' };
const seq = async () => Number((await stmt("SELECT value_json FROM settings WHERE key='reconciliation.change_seq'").first<{ value_json: string }>())?.value_json ?? '0');
let phone = 950;
const phoneNext = () => '+1202555' + String(++phone).padStart(4, '0');
const facts = () => ({ category_code: 'software', currency: 'USD' as const, amount: 1000, expense_date: '2026-03-05', payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null });

beforeAll(resetFamilies, 120000);

it('العدّاد بيتحرك مع كل مسار بيكتب مصدر (فاتورة/دفعة/مرتجع/مصروف)، والقراءة لوحدها مش بتحرّكه', async () => {
  await active('invoice', 'payment', 'refund', 'expense');
  await refundGate();
  const step = async (what: string, write: () => Promise<unknown>) => {
    const before = await seq();
    await write();
    const after = await seq();
    expect(after, `${what} لازم يحرّك العدّاد`).toBeGreaterThan(before);
    return after;
  };

  const f = (await createCard(phoneNext())).family.id;
  // ١) إصدار فاتورة (invoices + invoice_lines + journal_entries من الـ backfill).
  let i = '';
  await step('فاتورة', async () => { i = (await invoice(f, 'USD', false)).id; });

  // ٢) دفعة (payments + payment_allocations + invoices).
  let paymentId = '';
  await step('دفعة', async () => { paymentId = (await record(ctx(), { ...receipt(f, i, 400), paid_at: '2026-03-10T12:00:00.000Z' })).payment_id; });

  // ٣) مرتجع (refund_approvals + refunds) — طلب باعتماد من u_owner وتنفيذ من u_owner2 (فاصل مهام).
  await step('مرتجع', async () => {
    const allocation = await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1', paymentId).first<{ id: string }>();
    if (!allocation) throw Error('missing allocation');
    const idempotency_key = crypto.randomUUID();
    const approval = await createRefundApproval(ctx(owner), {
      payment_id: paymentId, currency: 'USD', amount: 1, reason_code: 'service_cancelled',
      requester_user_id: 'u_owner2', idempotency_key, allocations: [{ allocation_id: allocation.id, amount: 1 }],
    });
    await recordRefund(ctx(owner2), { approval_id: approval.approval_id, idempotency_key });
  });

  // ٤) مصروف (expenses + expense_history).
  await step('مصروف', async () => { await createExpense(ctx(), { expense: facts(), idempotency_key: crypto.randomUUID() }); });

  // ٥) القراءة: بتعيد الحساب لو البصمة اتغيّرت، ومش بتزوّد العدّاد (القراءة مش كتابة).
  const beforeRead = await seq();
  await reconcileLedger(ctx(owner), { limit: 10, after: null });
  expect(await seq(), 'القراءة مش كتابة').toBe(beforeRead);
}, 60000);
