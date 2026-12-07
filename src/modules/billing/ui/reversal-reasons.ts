// تسميات أكواد أسباب عكس الدفعة والمرتجع — مصدر واحد لكل الشاشات (مراجعة 7 ديسمبر 2026:
// كان نفس الكود بيتقال بثلاث صيغ مختلفة، و`recording_error` كان معروض كجملة خطأ في قايمة الاختيار).
// نفس ترتيب الخيارات اللي كان في شاشة التصحيحات (اتغيّر بالغلط في أول نسخة من الملف ده).
export const REVERSAL_REASONS = [
  ['recording_error', 'غلطة في التسجيل'],
  ['duplicate_payment', 'دفعة متكررة'],
  ['reallocate', 'إعادة تخصيص على فواتير تانية'],
  ['correction', 'تصحيح'],
  ['other', 'سبب تاني'],
] as const;

export const REFUND_REASONS = [
  ['service_cancelled', 'إلغاء الخدمة'],
  ['duplicate_payment', 'دفعة متكررة'],
  ['other', 'سبب تاني'],
] as const;

export const reversalReasonLabel = (code: string): string | null => REVERSAL_REASONS.find(([k]) => k === code)?.[1] ?? null;
export const refundReasonLabel = (code: string): string | null => REFUND_REASONS.find(([k]) => k === code)?.[1] ?? null;
