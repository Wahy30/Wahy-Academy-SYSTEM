// مراجعة cxn39: تقرير الإعلانات بيستثني الإيصال المصحَّح نقدًا (نفس الشرط المشترك). بيانات وهمية.
import { it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { adsReportData } from '../src/modules/reports/ads';
import { ulid } from '../src/shared/ulid';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, active, invoice, receipt, ctx, owner } from './support/accounting-review-2';

const iso = (day: number) => `2026-01-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const family = async (phone: string) => (await createCard(phone)).family.id;
async function pay(f: string, id: string, amount: number, currency: Currency, day: number) {
  return (await record(ctx(undefined, env.DB, new Date(iso(day))), { ...receipt(f, id, amount, currency), paid_at: iso(day) })).payment_id;
}
const reverse = (id: string, mode: 'cash_correction' | 'to_credit', day: number) => reversePayment(ctx(owner, env.DB, new Date(iso(day))), { payment_id: id, currency: 'USD', mode, reason_code: 'correction', reversal_reason: 'تصحيح قيد مسجل', idempotency_key: crypto.randomUUID() });

it('تقرير الإعلانات (أسر دافعة / ROAS) بيستثني الإيصال المصحَّح نقدًا كمان — نفس الشرط المشترك', async () => {
  await resetFamilies(); await active('invoice', 'refund', 'payment_reversal', 'credit_note', 'payment');
  const a = await family('+12025550194'), b = await family('+12025550195');
  for (const f of [a, b]) await env.DB.prepare(`INSERT INTO ads_attribution (id, family_id, campaign_id, campaign_name, adset_id, ad_id, ad_account, clicked_at, touch, created_at, updated_at) VALUES (?1, ?2, 'CX', 'Fake campaign CX', '50', 'ad1', 'usd', '2026-01-10T10:00:00.000Z', 'first', '2026-01-10T10:00:00.000Z', '2026-01-10T10:00:00.000Z')`).bind(ulid(), f).run();
  const ai = await invoice(a), bi = await invoice(b);
  await pay(a, ai.id, 100, 'USD', 16); const pb = await pay(b, bi.id, 200, 'USD', 16);
  await reverse(pb, 'cash_correction', 20);
  const data = await adsReportData(env.DB, '2026-01-01', '2026-02-01', 'campaign');
  expect(data.total.system.paid_families).toBe(1); // الأسرة المصحَّحة نقدًا مش دافعة
});
