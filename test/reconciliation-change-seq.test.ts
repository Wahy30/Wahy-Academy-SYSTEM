// قرار الأب ٧ ديسمبر ٢٠٢٦: أي كتابة على مستند مصدر لازم تحرّك عدّاد التغيير (`reconciliation.change_seq`)
// اللي بيخلّي جدول بنود المطابقة يعيد حساب نفسه. من غير التست ده، أول مسار جديد بيفوّت العدّاد
// والعيب بيرجع بصمت (الجدول القديم = عدّاد صفر = إقفال فترة فيها بنود).
import { beforeAll, it } from 'vitest';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, ctx, stmt, invoice, receipt, active } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createExpense } from '../src/modules/billing/expenses';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { owner } from './support/accounting-review-2';

const seq = async () => Number((await stmt("SELECT value_json FROM settings WHERE key='reconciliation.change_seq'").first<{ value_json: string }>())?.value_json ?? '0');
let phone = 950;
const phoneNext = () => '+1202555' + String(++phone).padStart(4, '0');
const facts = () => ({ category_code: 'software', currency: 'USD' as const, amount: 1000, expense_date: '2026-03-05', payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null });

beforeAll(resetFamilies, 120000);

it('العدّاد بيتحرك مع كل كتابة على مصدر، والقراءة لوحدها مش بتحرّكه', async () => {
  await active('invoice', 'payment', 'expense');
  const f = (await createCard(phoneNext())).family.id, i = (await invoice(f, 'USD', false)).id;

  // دفعة (payments + payment_allocations + invoices) — من مسار الخدمة، من غير أي نداء صريح لإعادة الحساب.
  const beforePayment = await seq();
  await record(ctx(), { ...receipt(f, i, 400), paid_at: '2026-03-10T12:00:00.000Z' });
  expect(await seq(), 'دفعة لازم تحرّك العدّاد').toBeGreaterThan(beforePayment);

  // مصروف (expenses + expense_history).
  const beforeExpense = await seq();
  await createExpense(ctx(), { expense: facts(), idempotency_key: crypto.randomUUID() });
  expect(await seq(), 'مصروف لازم يحرّك العدّاد').toBeGreaterThan(beforeExpense);

  // قراءة القايمة بتعيد الحساب لو البصمة اتغيّرت، ومش بتزوّد العدّاد.
  const beforeRead = await seq();
  await reconcileLedger(ctx(owner), { limit: 10, after: null });
  expect(await seq(), 'القراءة مش كتابة').toBe(beforeRead);
});
