// مفاتيح وحدة teachers — ثابتة في الكود، والأسماء المعروضة من settings (labels.<catalog>.<key>).
// ممنوع منطق على الاسم العربي. مفتاح جديد = سطر هنا ويتراجع.
import { CAIRO_TZ } from '../../shared/time';

/** المواد — الخدمات المؤكدة بس (CLAUDE.md §14 ملاحظة). */
export const SUBJECT_KEYS = ['recitation', 'tajweed', 'memorization', 'quran_circle', 'islamic_studies', 'arabic'] as const;
export const SUBJECT_LABELS: Record<(typeof SUBJECT_KEYS)[number], string> = {
  recitation: 'تصحيح التلاوة',
  tajweed: 'التجويد',
  memorization: 'التحفيظ والمراجعة',
  quran_circle: 'حلقات القرآن',
  islamic_studies: 'الدراسات الإسلامية',
  arabic: 'قواعد اللغة العربية',
};

/** لغات التدريس. */
export const LANGUAGE_KEYS = ['ar', 'en'] as const;
export const LANGUAGE_LABELS: Record<(typeof LANGUAGE_KEYS)[number], string> = { ar: 'عربي', en: 'إنجليزي' };

export const GENDER_KEYS = ['male', 'female'] as const;
export const GENDER_LABELS: Record<(typeof GENDER_KEYS)[number], string> = { male: 'مدرس', female: 'مدرسة' };

/** المنطقة الافتراضية للإتاحة (CLAUDE.md §6 teacher_availability). */
export const DEFAULT_AVAILABILITY_TZ = CAIRO_TZ;

/** أقصى عدد أيام في طلب عرض الإتاحة (حد الـ CPU — CLAUDE.md §5). */
export const OCCURRENCES_MAX_DAYS = 31;
export const OCCURRENCES_DEFAULT_DAYS = 7;

/** سبب تعليق الطوارئ (M-06) — مفاتيح ثابتة، والاسم من settings. الملاحظة المكتوبة إجبارية وبتتسجل في audit. */
export const SUSPEND_REASON_KEYS = ['security_concern', 'conduct', 'left_without_notice', 'other'] as const;
export type SuspendReason = (typeof SUSPEND_REASON_KEYS)[number];
export const SUSPEND_REASON_LABELS: Record<SuspendReason, string> = {
  security_concern: 'مشكلة أمان', conduct: 'سلوك', left_without_notice: 'ساب من غير إخطار', other: 'أخرى',
};
