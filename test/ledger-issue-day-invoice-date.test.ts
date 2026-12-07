// قرار الأب ٧ ديسمبر ٢٠٢٦ (١:٣٥): «القيد مرحّل 01-12-2026 والمستند بتاريخ 05-12-2026» — الـ05-12 كان created_at.
// القاعدة في 0192 بتقارن مع COALESCE(invoice_date, يوم created_at)، فيوم المستند لازم يبقى نفس العمود ده.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { DOCUMENT_DAY, issueDay } from '../src/modules/billing/ledger-issue-day';
import { createCard, resetFamilies } from './support/families-harness';

beforeEach(async () => { await resetFamilies(); });

const DAY_SQL = `SELECT ${DOCUMENT_DAY} AS document_day, ${issueDay} AS issue_day FROM (SELECT 'invoice' AS source_type, ?1 AS source_id) i`;

async function invoice(id: string, invoiceDate: string | null) {
  const c = await createCard('+121255512' + String(Math.floor(Math.random() * 90 + 10)));
  await env.DB.prepare(`INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at,invoice_date)
    VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-15','USD',100,0,100,'open','2026-12-05T09:00:00.000Z','user:u_owner','2026-12-05T09:00:00.000Z',?3)`).bind(id, c.family.id, invoiceDate).run();
  return env.DB.prepare(DAY_SQL).bind(id).first<{ document_day: string | null; issue_day: string | null }>();
}

describe('يوم مستند الفاتورة', () => {
  it('بياخد invoice_date — مش يوم إنشاء الصف', async () => {
    const row = await invoice('inv_day_a', '2026-11-15');
    expect(row?.document_day).toBe('2026-11-15');
    // البند بينتمي لفترة المستند (نوفمبر) مش لفترة الإنشاء (ديسمبر)
    expect(row?.issue_day).toBe('2026-11-15');
    expect(row?.document_day).not.toBe('2026-12-05');
  });

  it('من غير invoice_date بيرجع ليوم إنشاء الصف بتوقيت القاهرة', async () => {
    const row = await invoice('inv_day_b', null);
    expect(row?.document_day).toBe('2026-12-05');
  });
});
