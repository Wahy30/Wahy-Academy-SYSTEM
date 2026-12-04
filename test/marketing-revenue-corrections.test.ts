// مراجعة cxn39: إيصال اتصحح نقدًا مبيتحسبش في إيراد التسويق ولا في عدد الأسر الدافعة، و to_credit (النقد باقي) بيتحسب. بيانات وهمية.
import { it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { SQL_PAY } from '../src/modules/reports/marketing-revenue';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, active, invoice, receipt, ctx, owner } from './support/accounting-review-2';

const iso = (day: number) => `2026-01-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const family = async (phone: string) => (await createCard(phone)).family.id;
async function pay(f: string, id: string, amount: number, currency: Currency, day: number) {
  return (await record(ctx(undefined, env.DB, new Date(iso(day))), { ...receipt(f, id, amount, currency), paid_at: iso(day) })).payment_id;
}
const reverse = (id: string, mode: 'cash_correction' | 'to_credit', day: number) => reversePayment(ctx(owner, env.DB, new Date(iso(day))), { payment_id: id, currency: 'USD', mode, reason_code: 'correction', reversal_reason: 'تصحيح قيد مسجل', idempotency_key: crypto.randomUUID() });

it('إيراد التسويق بيستثني الإيصال المصحَّح نقدًا وبيحتفظ بـ to_credit', async () => {
  await resetFamilies(); await active('invoice', 'refund', 'payment_reversal', 'credit_note', 'payment');
  const a = await family('+12025550191'), b = await family('+12025550192'), c = await family('+12025550193');
  const ai = await invoice(a), bi = await invoice(b), ci = await invoice(c);
  await pay(a, ai.id, 100, 'USD', 16);
  const pb = await pay(b, bi.id, 200, 'USD', 16), pc = await pay(c, ci.id, 300, 'USD', 16);
  await reverse(pb, 'to_credit', 20); await reverse(pc, 'cash_correction', 20);
  const r = await env.DB.prepare(SQL_PAY).bind('2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z').all<{ level: string; currency: string; families: number; net: number }>();
  const month = r.results.find((x) => x.level === 'month' && x.currency === 'USD')!;
  expect(month.families).toBe(2); // الأسرة المصحَّحة نقدًا مش دافعة
  expect(month.net).toBe(300); // ١٠٠ + ٢٠٠ (to_credit محتفظ بالنقد)؛ الـ ٣٠٠ اتشالت
});
