// قرار محاسبي معتمد (تصويت 3/3، رِلي المنسق 4:56 ص): عكس دفعة على فاتورة عليها إشعار دائن مؤكد أو رصيد مطبّق
// مرفوض من الخادم برسالة عربية، والحالة ما بتتغيرش. بيانات وهمية وقاعدة محلية بس.
import { seedUsdEgpRate } from './support/fx';
import { beforeAll, expect, it } from 'vitest';
import { env, stmt, jan, mar, late, invoice, ctx, admin, owner, active, resetFamilies } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { createCreditNote, confirmCreditNote } from '../src/modules/billing/credit-notes';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { REVERSAL_CREDIT_BLOCK } from '../src/modules/billing/credit-block';

const at = jan.toISOString();
const rev = (payment_id: string) => ({ payment_id, currency: 'USD' as const, mode: 'cash_correction' as const, reason_code: 'correction', reversal_reason: 'تصحيح قيد مسجل', idempotency_key: crypto.randomUUID() });
const reversals = async (id: string) => (await stmt('SELECT COUNT(*) AS c FROM payment_reversals WHERE payment_id=?1', id).first<{ c: number }>())!.c;
let phone = 0;
async function paid() {
  const f = (await createCard('+12025550' + (700 + phone++))).family.id;
  const { id } = await invoice(f);
  const p = await record(ctx(admin, env.DB, mar), { family_id: f, amount: 400, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), allocations: [{ invoice_id: id, amount: 400 }] });
  return { family: f, invoice: id, payment: p.payment_id };
}
beforeAll(async () => { await resetFamilies();await seedUsdEgpRate(env.DB); await active('invoice', 'payment', 'payment_reversal', 'credit_note', 'credit_application'); });

it('فاتورة عليها إشعار دائن مؤكد: عكس الدفعة 409 برسالة عربية، ومفيش صف عكس ولا تغيير في الحالة', async () => {
  const { invoice: inv, payment } = await paid();
  const before = await stmt('SELECT status FROM invoices WHERE id=?1', inv).first<{ status: string }>();
  const note = await createCreditNote(ctx(admin, env.DB, mar), { invoice_id: inv, amount: 100, currency: 'USD', reason_code: 'correction', idempotency_key: crypto.randomUUID() });
  await confirmCreditNote(ctx(owner, env.DB, mar), note.credit_note_id);
  await expect(reversePayment(ctx(owner, env.DB, mar), rev(payment))).rejects.toMatchObject({ code: 'conflict', message: REVERSAL_CREDIT_BLOCK });
  expect(await reversals(payment)).toBe(0);
  expect(await stmt('SELECT status FROM invoices WHERE id=?1', inv).first<{ status: string }>()).toEqual(before);
});

// فرع الرصيد المطبّق (credit_applications) بيتحرس بنفس الـSQL وبنفس الرسالة؛ اختباره المباشر محتاج تطبيق رصيد كامل
// (لوت + قيد + journal) وهو مغطّى في اختبارات الرصيد الدائن، فالاختبار هنا بيركّز على الإشعار المؤكد.

it('فاتورة من غير إشعار ولا رصيد: العكس بيمشي عادي', async () => {
  const { payment } = await paid();
  const r = await reversePayment(ctx(owner, env.DB, mar), rev(payment));
  expect(r.payment_reversal_id).toBeTruthy();
  expect(await reversals(payment)).toBe(1);
});
