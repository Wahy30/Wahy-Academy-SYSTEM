// قرار أحمد 7 ديسمبر 2026: الأسهم لدورة حياة المستند بس، والتسوية شارة نصها من settlementHeadline.
import { describe, expect, it } from 'vitest';
import { invoiceBarSteps } from '../../modules/billing/ui/invoice/InvoiceStatusBar';
import { SETTLEMENT_TEXT, DOCUMENT_TEXT } from '../../modules/billing/settlement-labels';

describe('شريط حالة الفاتورة', () => {
  it('الأسهم مسودة ← صادرة بس، مش خمس حالات تسوية', () => {
    for (const k of ['unsettled', 'partially_settled', 'settled_in_full', 'settled_by_credit', 'mixed_settlement'] as const) {
      const { steps, active, badge } = invoiceBarSteps('issued', k);
      expect(steps.map(s => s.label)).toEqual([DOCUMENT_TEXT.draft, DOCUMENT_TEXT.issued]);
      expect(active).toBe('issued');
      expect(badge).toBe(SETTLEMENT_TEXT[k]);
    }
  });
  it('مسوّاة بإشعار دائن مش بتتعرض «مسددة» (00232)', () => {
    expect(invoiceBarSteps('issued', 'settled_by_credit').badge).toBe('مسوّاة بإشعار دائن');
  });
  it('المسودة على أول سهم من غير شارة، والملغاة خطوة واحدة', () => {
    expect(invoiceBarSteps('draft', null)).toMatchObject({ active: 'draft', badge: null });
    expect(invoiceBarSteps('void', null)).toEqual({ steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void', badge: null });
  });
  it('رد ناقص أو قيمة مش معروفة ← «غير مسددة»', () => {
    expect(invoiceBarSteps('issued', null).badge).toBe(SETTLEMENT_TEXT.unsettled);
    expect(invoiceBarSteps('issued', 'bogus').badge).toBe(SETTLEMENT_TEXT.unsettled);
  });
  it('عيب 00237: الحالة المركبة بتسمّي التغطية', () => {
    expect(invoiceBarSteps('issued', 'partially_settled', { note: true }).badge).toBe('مسوّاة جزئيًا بإشعار دائن');
    expect(invoiceBarSteps('issued', 'partially_settled', { credit: true }).badge).toBe('مسوّاة جزئيًا برصيد مطبّق');
    expect(invoiceBarSteps('issued', 'partially_settled', { note: true, credit: true }).badge).toBe('مسوّاة جزئيًا بإشعار دائن ورصيد مطبّق');
  });
});
