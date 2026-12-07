// قرار أحمد 7 ديسمبر 2026: الأسهم لدورة حياة المستند بس، وشارة التسوية اتشالت من الشريط (مكرّرة مع
// الشريط المايل على الفاتورة). نص التسوية بقى ليه مصدر واحد: settlementHeadline — والتست هنا بيغطيه
// من الدالة نفسها بدل ما يعدّي على حقل `badge` اللي اتمسح من invoiceBarSteps.
import { describe, expect, it } from 'vitest';
import { invoiceBarSteps } from '../../modules/billing/ui/invoice/InvoiceStatusBar';
import { SETTLEMENT_TEXT, DOCUMENT_TEXT, settlementHeadline, settlementText } from '../../modules/billing/settlement-labels';

describe('شريط حالة الفاتورة', () => {
  it('الأسهم مسودة ← صادرة بس، مش خمس حالات تسوية', () => {
    for (const k of ['unsettled', 'partially_settled', 'settled_in_full', 'settled_by_credit', 'mixed_settlement'] as const) {
      const { steps, active } = invoiceBarSteps('issued');
      expect(steps.map(s => s.label)).toEqual([DOCUMENT_TEXT.draft, DOCUMENT_TEXT.issued]);
      expect(active).toBe('issued');
      expect(Object.keys(invoiceBarSteps('issued'))).toEqual(['steps', 'active']);
      expect(settlementText(k)).toBe(SETTLEMENT_TEXT[k]);
    }
  });
  it('مسوّاة بإشعار دائن مش بتتعرض «مسددة» (00232)', () => {
    expect(settlementHeadline('settled_by_credit')).toBe('مسوّاة بإشعار دائن');
    expect(settlementHeadline('settled_by_credit')).not.toBe(SETTLEMENT_TEXT.settled_in_full);
  });
  it('المسودة على أول سهم، والملغاة خطوة واحدة', () => {
    expect(invoiceBarSteps('draft')).toMatchObject({ active: 'draft' });
    expect(invoiceBarSteps('void')).toEqual({ steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void' });
  });
  it('رد ناقص أو قيمة مش معروفة ← «مش متاحة» مش «غير مسددة»', () => {
    expect(settlementText(null)).toBe('مش متاحة');
    expect(settlementText('bogus')).toBe('مش متاحة');
    expect(settlementHeadline(null)).toBe('مش متاحة');
  });
  it('عيب 00237: الحالة المركبة بتسمّي التغطية', () => {
    expect(settlementHeadline('partially_settled', { note: true })).toBe('مسوّاة جزئيًا بإشعار دائن');
    expect(settlementHeadline('partially_settled', { credit: true })).toBe('مسوّاة جزئيًا برصيد مطبّق');
    expect(settlementHeadline('partially_settled', { note: true, credit: true })).toBe('مسوّاة جزئيًا بإشعار دائن ورصيد مطبّق');
  });
});
