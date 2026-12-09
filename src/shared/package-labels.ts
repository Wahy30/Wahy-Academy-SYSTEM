// أسماء الباقات المعروضة — قراءة مشتركة بين subscriptions وbilling.
// قاعدة الطبقات: القراءة المشتركة بين موديولين تروح src/shared، مش موديول بيستورد من موديول.
// المفاتيح ثابتة في الكود (seed الـ migration 0016)، والأسماء العربية هنا هي الافتراضي.

/** مدد الحصة المسموحة (CLAUDE.md §6 packages). */
export const LESSON_MINUTES = [30, 45, 60] as const;
export const LESSONS_PER_WEEK = [1, 2, 3, 4, 5] as const;

/** مفتاح الباقة = `m<دقايق>_w<حصص>`، والاسم المعروض من نفس التركيبة. */
export const PACKAGE_LABELS: Record<string, string> = Object.fromEntries(
  LESSON_MINUTES.flatMap((m) => LESSONS_PER_WEEK.map((w) => [`m${m}_w${w}`, `${m} دقيقة × ${w} في الأسبوع`])),
);
