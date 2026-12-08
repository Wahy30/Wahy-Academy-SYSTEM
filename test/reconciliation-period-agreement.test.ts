// قرار الأب ٧ ديسمبر ٢٠٢٦: العدّاد والقايمة والقبولات لازم يتفقوا على شهر البند.
// العيب اللي على الستيدج: الجدول المشتق كان بيحسب اليوم من created_at والتعبير الحيّ من invoice_date،
// فالصف الواحد كان مقبول في نوفمبر وبيمنع ديسمبر في نفس الوقت.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { recomputeIfStale, tablePeriodCount, viewIssueSet } from '../src/modules/billing/reconciliation-issues-store';
import { createCard, resetFamilies } from './support/families-harness';

beforeEach(async () => { await resetFamilies(); });

const INVOICE = 'inv_period_agreement';
const CREATED = '2026-12-05T09:00:00.000Z';
const DOC_DATE = '2026-11-15';
const POSTED = '2026-12-01';

async function fixture() {
  const c = await createCard('+12125551301');
  await env.DB.prepare(`INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at,invoice_date)
    VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-15','USD',100,0,100,'open',?3,'user:u_owner',?3,?4)`)
    .bind(INVOICE, c.family.id, CREATED, DOC_DATE).run();
  // مفيش قيد مرحّل هنا: الحالة دي بتغطي اتفاق **شهر المستند** (العيب اللي كان: period_key من created_at).
  // بند الترحيل في شهر تاني محكوم بـposting_period_key في periodScopeSql وحارس 0190 (تست تاني).
}

describe('شهر البند: المصدر الحيّ والجدول المشتق بيتفقوا', () => {
  it('المستند نوفمبر والصف متولد ديسمبر ← يوم البند نوفمبر في المصدرين، والعدّاد يطابقهم', async () => {
    await fixture();
    await recomputeIfStale(env.DB);

    // (١) المصدر الحيّ (الـviews) بيقول نوفمبر — يوم المستند
    const live = (await viewIssueSet(env.DB)).filter((r) => r.key.startsWith('invoice|' + INVOICE + '|'));
    expect(live.length).toBeGreaterThan(0);
    expect(live.every((r) => r.day === DOC_DATE)).toBe(true);

    // (٢) الجدول المشتق — نفس اليوم، مش يوم الإنشاء
    const derived = await env.DB.prepare('SELECT DISTINCT period_key, posting_period_key FROM reconciliation_issues WHERE source_type=?1 AND source_id=?2')
      .bind('invoice', INVOICE).all<{ period_key: string | null; posting_period_key: string | null }>();
    expect(derived.results.every((r) => r.period_key === '2026-11')).toBe(true);
    // (٣) الاتفاق: العدّاد بيعد البند في شهر مستنده
    expect(await tablePeriodCount(env.DB, '2026-11')).toBeGreaterThan(0);

    // (٤) والعدّاد = عدد صفوف نفس الشهر في الجدول المشتق (نفس الفلتر، نفس المصدر)
    for (const p of ['2026-11']) {
      const rows = await env.DB.prepare(`SELECT COUNT(*) AS c FROM reconciliation_issues
        WHERE accepted=0 AND (period_key=?1 OR posting_period_key=?1 OR period_key IS NULL)`).bind(p).first<{ c: number }>();
      expect(await tablePeriodCount(env.DB, p)).toBe(rows!.c);
    }
  });
});
