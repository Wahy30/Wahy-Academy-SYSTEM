import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORM_MESSAGES } from '../form/messages';

// ٩ ديسمبر ٢٠٢٦: نصوص شاشة تسجيل الدفعة بقت في كتالوج الرسايل.
// التست ده بيفشل قبل النقل لأن النصوص كانت مكتوبة جوّه الشاشة، وبينجح بعده.
const source = readFileSync(join(process.cwd(), 'src/modules/billing/ui/PaymentForm.tsx'), 'utf8');

describe('شاشة تسجيل الدفعة', () => {
  it('مفيش نص من نصوص الشاشة مكتوب جوّه الملف', () => {
    const texts = [
      'اختار الأسرة من بطاقة الأسرة الخاص بيها.',
      'اختار الأسرة من القايمة الأول.',
      'اختار العملة (جنيه أو دولار).',
      'المبلغ لازم يكون رقم أكبر من صفر.',
      'تاريخ الدفع مش يوم موجود في التقويم. اختار تاريخ صحيح من التقويم.',
      'من غير رقم فاتورة. اكتب رقم الفاتورة أو شيل السطر.',
      'المبلغ المخصص أكبر من المتبقي على الفاتورة',
      'علّم إن دي دفعة منفصلة الأول.',
      'راجع العملية وعلّم إنك عايز تعيد بنفس البيانات.',
      'أقصى ٥٠ سطر تخصيص في الدفعة الواحدة.',
      'لازم تفضل جهة واحدة على الأقل للدفعة.',
      'اكتب جزء من اسم الأسرة',
      'مثال: TRX-88213',
      'نفس المرجع على نفس الحساب والعملة بيترفض',
      'ادخل مبلغ كل تخصيص. النظام بيتحقق',
      'اكتب معرّف الفاتورة اللي مع الأسرة في خانة',
      'حسابك ملوش صلاحية يعمل الإجراء ده',
    ];
    for (const text of texts) expect(source).not.toContain(text);
  });
  it('مفاتيح الشاشة موجودة في الكتالوج بنصوصها', () => {
    const keys = ['payFamilyFromCard', 'payFamilyFirst', 'payCurrencyFirst', 'payAmountNumber', 'payDateInvalid',
      'payLineNoInvoice', 'payOverRemaining', 'payMarkSeparateFirst', 'payReviewRetryFirst', 'payAllocMax', 'payAllocMin',
      'payFamilyPlaceholder', 'payRefPlaceholder', 'payRefHelp', 'payAllocHint', 'payInvoiceHint', 'payFamilyEmpty'];
    for (const key of keys) expect(FORM_MESSAGES).toHaveProperty(key);
    expect(FORM_MESSAGES.payFamilyFirst).toBe('اختار الأسرة من القايمة الأول.');
    expect(FORM_MESSAGES.payAllocMax).toBe('أقصى ٥٠ سطر تخصيص في الدفعة الواحدة. قسّم الدفعة على دفعتين لو محتاج أكتر.');
    expect(FORM_MESSAGES.payFamilyEmpty).toBe('اختار الأسرة');
  });
});
