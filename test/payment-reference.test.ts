// 0141 (قرار أحمد، رِلي المنسق 1:22 ص): الدفعة بتاخد رقم مقروء PAY/YYYY/NNNNN بعدّاد سنوي مستقل، زي الفواتير.
// بيانات وهمية وD1 محلي بس.
import { it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { record } from '../src/modules/billing/service';
import { createCard } from './support/families-harness';
import { active, env, expect, invoice, receipt, ctx, resetFamilies, stmt } from './support/accounting-review-2';

const iso = '2026-01-20T12:00:00.000Z';
const pay = async (f: string, id: string, amount: number, currency: Currency = 'USD') =>
  (await record(ctx(undefined, env.DB, new Date(iso)), { ...receipt(f, id, amount, currency), paid_at: iso })).payment_id;
const ref = async (paymentId: string) => stmt('SELECT journal, reference FROM payments WHERE id=?1', paymentId).first<{ journal: string; reference: string }>();

it('a recorded payment gets the next annual PAY number, and the year comes from the Cairo payment date', async () => {
  await resetFamilies(); await active('invoice', 'payment');
  const f = (await createCard('+12025550301')).family.id, inv = await invoice(f);
  const first = await pay(f, inv.id, 400);
  expect(await ref(first)).toEqual({ journal: 'PAY', reference: 'PAY/2026/00001' });
  const second = await pay(f, inv.id, 600);
  expect(await ref(second)).toEqual({ journal: 'PAY', reference: 'PAY/2026/00002' });
  // الأرقام مسجلة في سجل التدقيق مع الصف، والعداد ما بيرجعش لورا.
  expect((await stmt("SELECT COUNT(*) AS n FROM audit_log WHERE entity='payments' AND json_extract(after_json,'$.reference') LIKE 'PAY/2026/%'").first<{ n: number }>())!.n).toBe(2);
  expect((await stmt('SELECT COUNT(*) AS n FROM payment_number_gaps').first<{ n: number }>())!.n).toBeGreaterThanOrEqual(1);
  expect((await stmt("SELECT gaps FROM payment_number_gaps WHERE journal='PAY' AND number_year='2026'").first<{ gaps: number }>())!.gaps).toBe(0);
});

it('the unique index refuses a duplicated payment number', async () => {
  const row = await stmt("SELECT reference FROM payments WHERE journal='PAY' ORDER BY reference LIMIT 1").first<{ reference: string }>();
  await expect(env.DB.prepare("UPDATE payments SET reference=?1 WHERE id=(SELECT id FROM payments WHERE journal='PAY' ORDER BY reference DESC LIMIT 1)").bind(row!.reference).run()).rejects.toThrow(/UNIQUE/);
});
