// ٩ ديسمبر ٢٠٢٦ (ملاحظة المالك): مسار المعاينة ومسار الطباعة بيبنوا مستند الصورة من نفس مستند الـAPI.
// التحويل بقى دالة واحدة (storedFromDocument)، والتست ده بيحرس حاجتين:
//   ١. رقم الاشتراك بيظهر في سطر البند المطبوع (٠٢٠٧).
//   ٢. أي حقل على البند أو على المستند بيتنقل زي ما هو — حقل جديد يتنسى في التحويل يفشل هنا.
import { describe, expect, it } from 'vitest';
import { buildStoredInvoiceModel, storedFromDocument, type StoredInvoiceLine } from '../invoice-image';

const line: StoredInvoiceLine = { amount: 1000, discount_amount: 0, child_name: 'طفل تجريبي', package_key: 'm30_w2', subscription_reference: 'SUB/2026/00007' };
const doc = {
  invoice: { id: '01M9D7TY4PZDET145H403RTS7J', period_start: '2026-12-01', period_end: '2027-01-01', due_date: '2026-12-05', currency: 'USD' as const, subtotal: 1000, discount_total: 0, total: 1000, status: 'open' },
  reference: 'INV/2026/00001', void_reason: null, returned_as_credit: null, family_name: 'أسرة تجريبية', family_name_state: 'named',
  paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: 1000, lines: [line],
};

describe('مستند صورة الفاتورة', () => {
  it('بينقل كل حقول المستند والبند زي ما هي (مفيش حقل بيتنسى)', () => {
    const stored = storedFromDocument(doc);
    expect(stored).toMatchObject({ ...doc.invoice, reference: 'INV/2026/00001', family_name: 'أسرة تجريبية', lines: doc.lines });
    expect(stored.lines).toEqual([line]);
  });
  it('رقم الاشتراك بيظهر جنب الباقة في سطر البند المطبوع', () => {
    const model = buildStoredInvoiceModel(storedFromDocument(doc), { m30_w2: 'باقة تجريبية' }, { lang: 'ar' });
    expect(model.lines[0]!.sub).toContain('SUB/2026/00007');
    expect(model.lines[0]!.sub).toContain('باقة تجريبية');
    expect(model.lines[0]!.label).toBe('طفل تجريبي');
  });
  it('بند من غير رقم اشتراك بيفضل يعرض الباقة بس (مش بيكتب undefined)', () => {
    const model = buildStoredInvoiceModel(storedFromDocument({ ...doc, lines: [{ ...line, subscription_reference: null }] }), { m30_w2: 'باقة تجريبية' }, { lang: 'ar' });
    expect(model.lines[0]!.sub).toBe('باقة تجريبية');
  });
});
