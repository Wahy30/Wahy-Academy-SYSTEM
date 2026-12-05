// قرار 5 ديسمبر: تاريخ الاستحقاق بين تاريخ الفاتورة وسنة بعده، وتاريخ الإصدار ممنوع في المستقبل.
// الحارس على المسودات والصادرة (نفس مُدخَل المسودة) — والصفوف الموجودة مش بتتلمس.
import { describe, expect, it } from 'vitest';
import { normalizeDraft } from '../src/modules/billing/invoice-drafts';

const FID = '01M8Q7KTMH5RDCRTM0GV00QT8N', SID = '01M93TFGQPKVE00A83HWGS4ENE';
const base = {
  family_id: FID, period_start: '2026-11-01', period_end: '2026-11-30', due_date: '2026-12-10',
  invoice_date: '2026-11-30', currency: 'USD', discount: { mode: 'amount', value: 0 },
  lines: [{ subscription_id: SID, currency: 'USD', amount: 100, discount: { mode: 'amount', value: 0 } }],
};
const run = (over: Record<string, unknown>) => () => normalizeDraft({ ...base, ...over }, 10000, '2026-12-05');

describe('حارس تواريخ الفاتورة', () => {
  it('الصح بيدخل: استحقاق بعد الفاتورة بـ10 أيام', () => {
    expect(run({})()).toMatchObject({ due_date: '2026-12-10', invoice_date: '2026-11-30' });
  });
  it('استحقاق قبل تاريخ الفاتورة ← رفض', () => {
    expect(run({ due_date: '2026-11-29' })).toThrow(/تاريخ الاستحقاق لازم يكون بين تاريخ الفاتورة وسنة بعده/);
  });
  it('استحقاق أبعد من سنة ← رفض', () => {
    expect(run({ due_date: '2027-12-01' })).toThrow(/تاريخ الاستحقاق/);
  });
  it('سنة بالظبط مسموحة', () => {
    expect(run({ due_date: '2027-11-30' })()).toMatchObject({ due_date: '2027-11-30' });
  });
  it('تاريخ إصدار في المستقبل ← رفض', () => {
    expect(run({ invoice_date: '2026-12-06' })).toThrow(/تاريخ الفاتورة مينفعش يكون في المستقبل/);
  });
});
