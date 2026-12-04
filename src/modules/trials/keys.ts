// مفاتيح وحدة trials — ثابتة في الكود، والأسماء المعروضة من settings (labels.<catalog>.<key>).
// ممنوع منطق على الاسم العربي. مفتاح جديد = سطر هنا ويتراجع.

/** حالة التجربة (CLAUDE.md §6 trials). */
export const TRIAL_STATUS_KEYS = ['booked', 'attended', 'no_show', 'rescheduled', 'cancelled'] as const;
export type TrialStatus = (typeof TRIAL_STATUS_KEYS)[number];
export const TRIAL_STATUS_LABELS: Record<TrialStatus, string> = {
  booked: 'محجوزة',
  attended: 'حضرت',
  no_show: 'محضرتش',
  rescheduled: 'اتأجلت',
  cancelled: 'اتلغت',
};

/** حالات بتشغل وقت المدرس (التداخل). المتأجلة والملغية بتسيب الوقت فاضي. */
export const BUSY_TRIAL_STATUSES: readonly TrialStatus[] = ['booked', 'attended', 'no_show'];

/** مدة التجربة بالدقايق (حد أمان — المدة نفسها بتتبعت مع كل حجز). */
export const TRIAL_MIN_MINUTES = 15;
export const TRIAL_MAX_MINUTES = 120;

/** مهلة لينك الجروب (قرار مهمة 6 نقطة 3): ساعات من الحجز — من settings، الافتراضي 12. */
export const GROUP_LINK_DEADLINE_HOURS_SETTING = 'trials.group_link_deadline_hours';
export const GROUP_LINK_DEADLINE_HOURS_DEFAULT = 12;
/** …وبحد أقصى قبل بداية التجربة بالدقايق دي — من settings، الافتراضي 60. */
export const GROUP_LINK_LEAD_MINUTES_SETTING = 'trials.group_link_lead_minutes';
export const GROUP_LINK_LEAD_MINUTES_DEFAULT = 60;

/** أقصى عدد أيام في طلب المواعيد الفاضية (حد الـ CPU — CLAUDE.md §5). */
export const SLOTS_MAX_DAYS = 14;
export const SLOTS_DEFAULT_DAYS = 7;
/** أقصى عدد تجارب في صفحة القائمة. */
export const LIST_LIMIT_MAX = 200;
