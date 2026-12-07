// قرار اللجنة 7 ديسمبر 2026: الشريط بيعرض تصنيف التسوية المشتق — مكانش فيه قايمة ثابتة تانية.
import { describe, expect, it } from 'vitest';
import { invoiceBarSteps } from '../../modules/billing/ui/invoice/InvoiceStatusBar';
import { SETTLEMENT_TEXT, DOCUMENT_TEXT } from '../../modules/billing/settlement-labels';

describe('شريط حالة الفاتورة', () => {
  it('كل حالة تسوية بتظهر بنصها ونشاطها الصح، مش «مسددة» ثابتة', () => {
    for (const k of ['unsettled', 'partially_settled', 'settled_in_full', 'settled_by_credit', 'mixed_settlement'] as const) {
      const { steps, active } = invoiceBarSteps('issued', k);
      expect(active).toBe(k);
      expect(steps.map(s => s.label)).toContain(SETTLEMENT_TEXT[k]);
      expect(steps).toHaveLength(5);
    }
  });

  it('مسوّاة بإشعار دائن مش بتتعرض كـ«مسددة» على الشريط (00232)', () => {
    const { active, steps } = invoiceBarSteps('issued', 'settled_by_credit');
    expect(steps.find(s => s.key === active)!.label).toBe('مسوّاة بإشعار دائن');
    expect(steps.find(s => s.key === active)!.label).not.toBe(SETTLEMENT_TEXT.settled_in_full);
  });

  it('المسودة والملغاة: خطوة واحدة بحالة المستند، ومفيش حالة تسوية', () => {
    expect(invoiceBarSteps('draft', null)).toEqual({ steps: [{ key: 'draft', label: DOCUMENT_TEXT.draft }], active: 'draft' });
    expect(invoiceBarSteps('void', null)).toEqual({ steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void' });
  });

  it('رد ناقص من عميل قديم (مفيش settlement) بيرجع لغير مسددة، مش لحالة مخترعة', () => {
    expect(invoiceBarSteps('issued', null).active).toBe('unsettled');
    expect(invoiceBarSteps('issued', 'bogus').active).toBe('unsettled');
  });
});
