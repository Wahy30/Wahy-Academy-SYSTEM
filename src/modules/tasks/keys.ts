// مفاتيح وحدة tasks — ثابتة في الكود، والأسماء المعروضة من settings (labels.task_types.<key>).
import type { TaskTypeKey } from '../../contracts/types';

/** الأسماء الافتراضية لأنواع المهام (CLAUDE.md §٦ tasks). العنوان بيتنسخ من هنا وقت الإنشاء — من غير أي بيانات شخصية. */
export const TASK_TYPE_LABELS: Record<TaskTypeKey, string> = {
  next_step: 'الخطوة الجاية',
  followup: 'متابعة',
  escalation: 'تصعيد',
  rebook_trial: 'إعادة حجز تجربة',
  renewal: 'تجديد',
  early_warning_absence: 'إنذار مبكر: غياب',
  early_warning_overdue: 'إنذار مبكر: فاتورة متأخرة',
  early_warning_reschedules: 'إنذار مبكر: غيّر مواعيده كتير',
  satisfaction_call: 'مكالمة رضا',
  referral_reward: 'مكافأة ترشيح',
  referral_ask: 'اطلب ترشيح',
  group_link_timeout: 'مهلة لينك الجروب عدّت',
  progress_report_fill: 'املا تقرير التقدم',
  progress_report_send: 'ابعت تقرير التقدم',
  teacher_near_capacity: 'المدرس قرب من حد ساعاته',
  system_alert: 'تنبيه النظام',
  trial_reminder: 'تذكير التجربة',
  trial_offer: 'ابعت العرض (نفس اليوم)',
  lesson_conflict: 'حصة اتخطت بسبب تضارب',
  teacher_reassign: 'وزّع طلاب المدرس (اتعلق طوارئ)',
  pause_hold_warning: 'مراجعة عودة الأسرة قبل انتهاء حجز المواعيد', // Internal staff task only; no automated family messaging.
};

/**
 * المهمة لما مسؤول الكارت مش موجود أو مش نشط (قرار مهمة ٦ نقطة ٤ المعدّل): منسّق محدد من settings (المفتاح ثابت هنا،
 * والقيمة user id)، ولو مفيش قيمة (أو الحساب مش نشط) ← طابور دور التنسيق. مفيش مهمة من غير مسؤول.
 */
export const FALLBACK_COORDINATOR_SETTING = 'tasks.fallback_coordinator_id';
export const FALLBACK_ASSIGNEE = 'role:coordinator';

/** dedupe_key لكل مهمة مربوطة بتجربة — `<نوع>:<trial_id>` (المهمة تطلع مرة واحدة بس، حتى لو الحدث أو الـ Cron اتعاد). */
export const trialTaskKeys = (trialId: string) => ({
  reminder24h: `trial_reminder_24h:${trialId}`,
  reminder1h: `trial_reminder_1h:${trialId}`,
  groupLink: `group_link_timeout:${trialId}`,
  offer: `trial_offer:${trialId}`,
  rebook: `rebook_trial:${trialId}`,
});

/** قبل بداية التجربة بالدقايق دي (TASKS.md مهمة ٦: تذكير ٢٤س وساعة). */
export const REMINDER_OFFSETS_MIN = { reminder24h: 24 * 60, reminder1h: 60 } as const;

/** أقصى عدد تجارب في فحص مهلة الجروب كل ٥ دقايق (حد الـ CPU). */
export const GROUP_LINK_SCAN_LIMIT = 100;

/**
 * أنواع مهام التواصل مع الأسرة (CLAUDE.md §٧ قاعدة ٨): ممنوعة على كارت opt-out، ولو الأسرة طلبت opt-out بعد ما اتعملت
 * ← المفتوح منها بيتلغي (من حدث family.updated — backlog مهمة ٦). مهام المدرس والنظام والإنذار الداخلي مش منها.
 * Task 7b: pause_hold_warning remains opt-out protected because it concerns family follow-up, even though it is staff-only.
 */
export const CONTACT_TASK_TYPES: readonly TaskTypeKey[] = [
  'trial_reminder', 'group_link_timeout', 'trial_offer', 'rebook_trial', 'followup', 'renewal', 'satisfaction_call', 'referral_ask', 'progress_report_send', 'pause_hold_warning',
];

/** مهمة «المدرس قرب من حد ساعاته» — مرة واحدة لكل مرة الحد اتعدّى (الحدث بيطلع بس وقت العبور). */
export const nearCapacityKey = (teacherId: string, eventId: string) => `teacher_near_capacity:${teacherId}:${eventId}`;

/** مهمة تضارب التوليد — مربوطة بالتضارب ومرة فتحه (opened_at): لو اتلغى واتفتح تاني ← مهمة جديدة. */
export const lessonConflictKey = (conflictId: string, openedAt: string) => `lesson_conflict:${conflictId}:${openedAt}`;
/** مهمة إعادة توزيع طلاب مدرس اتعلق — مرة واحدة لكل تعليق (وقت التعليق). */
export const teacherReassignKey = (teacherId: string, suspendedAt: string) => `teacher_reassign:${teacherId}:${suspendedAt}`;
