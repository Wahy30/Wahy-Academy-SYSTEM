// قرار 5 ديسمبر (أ — منطق أودو): تاريخ الإصدار = يوم الإصدار الفعلي وممنوع في المستقبل، والاستحقاق قبله مسموح
// وبانر تحذير في الواجهة بس. السقف الوحيد: الاستحقاق ميبعدش عن تاريخ الإصدار بأكتر من سنة.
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
  it('استحقاق قبل تاريخ الفاتورة ← مسموح (قرار 5 ديسمبر أ: زي أودو، التحذير في الواجهة بس)', () => {
    expect(run({ due_date: '2026-11-29' })()).toMatchObject({ due_date: '2026-11-29', invoice_date: '2026-11-30' });
  });
  it('من غير تاريخ إصدار: الافتراضي النهاردة حتى لو الاستحقاق قديم — مش بنزوّر تاريخ المستند', () => {
    expect(run({ invoice_date: undefined, due_date: '2026-01-05' })()).toMatchObject({ invoice_date: '2026-12-05', due_date: '2026-01-05' });
  });
  it('استحقاق أبعد من سنة ← رفض', () => {
    expect(run({ due_date: '2027-12-01' })).toThrow(/تاريخ الاستحقاق مينفعش يكون بعد تاريخ الفاتورة/);
  });
  it('سنة بالظبط مسموحة', () => {
    expect(run({ due_date: '2027-11-30' })()).toMatchObject({ due_date: '2027-11-30' });
  });
  it('تاريخ إصدار في المستقبل ← رفض', () => {
    expect(run({ invoice_date: '2026-12-06' })).toThrow(/تاريخ الفاتورة مينفعش يكون في المستقبل/);
  });
  // قرار 7 ديسمبر 2026 (عيب QA: سنة 1900 كانت بتتقبل): أقدم تاريخ للفترة 01/01/2000، ورسالته بتقول السنة مش الترتيب.
  it('سنة 1900 في الفترة ← رفض برسالة السنة', () => {
    expect(run({ period_start: '1900-01-01', period_end: '2026-11-30' })).toThrow(/قبل 01\/01\/2000/);
  });
  it('الحد نفسه 01/01/2000 مسموح', () => {
    expect(run({ period_start: '2000-01-01', period_end: '2026-11-30' })()).toMatchObject({ period_start: '2000-01-01' });
  });
});
