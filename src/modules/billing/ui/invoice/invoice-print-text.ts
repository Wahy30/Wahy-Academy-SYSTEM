// ٩ ديسمبر ٢٠٢٦ — نصوص فشل طباعة الفاتورة، في ملف خفيف عشان الشاشة تستوردها من غير محرك الصورة.
export const INVOICE_IDENTITY_REASON = 'invoice_identity_unavailable';
/**
 * رسالة عامة «حاول تاني» على فشل قراءة الأكاديمية بتخلّي الموظف يعيد المحاولة عشر مرات وهو مش عارف
 * إن المشكلة في الإعدادات مش في الطابعة. فبنسمّي السبب والخطوة.
 */
export function printFailureText(e: unknown): string {
  const reason = (e as { reason?: unknown } | null)?.reason;
  if (reason === INVOICE_IDENTITY_REASON) return 'مش قادر أقرأ بيانات الأكاديمية (الاسم/الشعار/التواصل)، فمش هطبع فاتورة بلا اسم. جرّب تاني بعد شوية، ولو المشكلة مستمرة راجع إعدادات الأكاديمية.';
  return 'تعذر تجهيز نسخة الطباعة، حاول تاني.';
}
