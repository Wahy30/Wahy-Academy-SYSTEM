// مفاتيح وحدة subscriptions — ثابتة في الكود، والأسماء المعروضة من settings (labels.<catalog>.<key>).
// ممنوع منطق على الاسم العربي. مفتاح جديد = سطر هنا ويتراجع.

/** مدد الحصة المسموحة (CLAUDE.md §٦ packages). */
export const LESSON_MINUTES = [30, 45, 60] as const;
export const LESSONS_PER_WEEK = [1, 2, 3, 4, 5] as const;

/**
 * الباقات = نفس seed الـ migration 0016 (المدة × عدد الحصص في الأسبوع). المفتاح `m<دقايق>_w<حصص>`.
 * TODO(§١٤ س٥): الباقات الفعلية من المالك — باقة جديدة = migration جديدة + سطر هنا (تيست بيقارن الاتنين).
 */
export const PACKAGE_KEYS = LESSON_MINUTES.flatMap((m) => LESSONS_PER_WEEK.map((w) => `m${m}_w${w}`));
export const PACKAGE_LABELS: Record<string, string> = Object.fromEntries(
  LESSON_MINUTES.flatMap((m) => LESSONS_PER_WEEK.map((w) => [`m${m}_w${w}`, `${m} دقيقة × ${w} في الأسبوع`])),
);

export const SUBSCRIPTION_STATUS_KEYS = ['active', 'paused', 'stopped'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUS_KEYS)[number];
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = { active: 'نشط', paused: 'متوقف مؤقتًا', stopped: 'وقف' };

export const LESSON_STATUS_KEYS = ['scheduled', 'held', 'student_absent', 'teacher_absent', 'cancelled', 'rescheduled'] as const;
export type LessonStatus = (typeof LESSON_STATUS_KEYS)[number];
export const LESSON_STATUS_LABELS: Record<LessonStatus, string> = {
  scheduled: 'مجدولة', held: 'اتعملت', student_absent: 'الطالب غاب', teacher_absent: 'المدرس غاب', cancelled: 'اتلغت', rescheduled: 'اتأجلت',
};
/** حالات بتشغل وقت المدرس/الطفل. الملغية والمتأجلة بتسيب الوقت فاضي. */
export const BUSY_LESSON_STATUSES: readonly LessonStatus[] = ['scheduled', 'held', 'student_absent', 'teacher_absent'];

export const CHANGED_BY_PARTY_KEYS = ['family', 'teacher', 'academy'] as const;
export type ChangedByParty = (typeof CHANGED_BY_PARTY_KEYS)[number];
export const CHANGED_BY_PARTY_LABELS: Record<ChangedByParty, string> = { family: 'الأسرة', teacher: 'المدرس', academy: 'الأكاديمية' };

/**
 * أسباب التوقف. TODO(§١٤ س٩ — مؤقتة لحد تأكيد المالك): المفاتيح دي اقتراح، والأسماء بتتعدل من settings.
 * `changed` مفتاح نظام: الاشتراك اتقفل لأنه اتغير بسطر جديد (باقة/مدرس/جدول) — مبيتقبلش من الإيقاف اليدوي،
 * وتقرير أسباب التوقف بيستبعده (الساعات بتتحسب بالفرق بين القديم والجديد).
 */
export const STOP_REASON_KEYS = ['price', 'schedule', 'child_not_interested', 'busy_or_travel', 'financial', 'teacher_fit', 'goal_reached', 'other', 'changed'] as const;
export type StopReason = (typeof STOP_REASON_KEYS)[number];
export const SYSTEM_STOP_REASON: StopReason = 'changed';
export const STOP_REASON_LABELS: Record<StopReason, string> = {
  price: 'السعر', schedule: 'المواعيد', child_not_interested: 'الطفل مش مهتم', busy_or_travel: 'انشغال أو سفر', financial: 'ظروف مادية',
  teacher_fit: 'مش مرتاحين مع المدرس', goal_reached: 'حقق هدفه', other: 'أخرى', changed: 'اتغير (اشتراك جديد)',
};

/** توليد الحصص لقدام (CLAUDE.md §٦ lessons: أسبوعين) — من settings. */
export const LESSON_HORIZON_DAYS_SETTING = 'subscriptions.lesson_horizon_days';
export const LESSON_HORIZON_DAYS_DEFAULT = 14;
/** تنبيه حد ساعات المدرس: نسبة من max_weekly_minutes (CLAUDE.md §٦ — الافتراضي ٩٠٪). */
export const CAPACITY_WARN_PERCENT_SETTING = 'teachers.capacity_warn_percent';
export const CAPACITY_WARN_PERCENT_DEFAULT = 90;

/** عدد الاشتراكات في دفعة توليد الحصص (حد الـ CPU — CLAUDE.md §٥). */
export const GENERATE_BATCH = 10;
export const GENERATE_JOB = 'subscriptions.generateLessons';
export const LIST_LIMIT_MAX = 200;
