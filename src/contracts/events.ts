// كتالوج الأحداث (CLAUDE.md §٤). الاسم ثابت؛ أي حدث جديد = تعديل هنا ويتراجع.
import type { IsoDateTime, StageKey, Ulid } from './types';

export const EVENT_NAMES = [
  'family.created',
  'family.updated',
  'family.stageChanged',
  'family.qualified',
  'family.lost',
  'family.disqualified',
  'family.prioritySuggested', // مرحلة ٢
  'family.merged', // مهمة ٣: كل وحدة فيها family_id تنقل صفوفها من source لـ target
  'family.mergeAuditRedaction', // post-commit erasure cleanup for a delayed merge
  'family.anonymized', // مهمة ٣: كل وحدة تمسح البيانات الشخصية عندها للأسرة دي
  'families.optOutSuppressionBackfilled', // م112/P1: تشغيلة الملء الرجعي لسجل الكبت (أرقام فقط)
  'trial.booked',
  'trial.rescheduled',
  'trial.attended',
  'trial.noShow',
  'trial.reportReady',
  'trial.cancelled', // مهمة ٦: التجربة اتلغت ← وحدة tasks بتلغي التذكيرات المتبقية
  'trial.groupJoined', // مهمة ٦ (مراجعة PR #7): الأسرة دخلت الجروب ← مهمة مهلة الجروب بتتقفل done
  'trial.offerSent', // مهمة ٦ (مراجعة PR #7): العرض اتبعت ← مهمة العرض بتتقفل done
  'subscription.created',
  'subscription.changed',
  'subscription.paused',
  'subscription.pauseHold',
  'subscription.resumed',
  'subscription.stopped',
  'lesson.held',
  'lesson.absent',
  'lesson.attendance_corrected',
  'lesson.cancelled',
  'lesson.rescheduled',
  'lesson.generationConflict',
  'progressReport.submitted', // مرحلة ٢
  'progressReport.sent', // مرحلة ٢
  'progressReport.delivery', // H (6 ديسمبر): نتيجة قناة الإرسال — المحادثات بتطلعه، الاشتراكات بتكتب الحالة
  'consent.testimonialGiven', // مرحلة ٢
  'consent.testimonialWithdrawn', // مرحلة ٢
  'teacher.nearCapacity',
  'teacher.suspended',
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  'staff.anonymized',
  'invoice.issued',
  'invoice.overdue',
  'payment.recorded',
  'payment.refunded',
  'task.created',
  'task.escalated',
  // بند الاستعادة ١: كود استعادة اتصدر أو اتسترد مُعلَّم ← tasks بترفع تنبيه نظام.
  'auth.resetCodeIssued',
  'auth.resetCodeFlagged',
  'whatsapp.messageReceived', // مرحلة ٢
  'whatsapp.windowExpiring', // مرحلة ٢
  // المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦): families ربطت رسالة برقم جديد بكارت (اتعمل أو اتلقى) ← conversations تربط سجل الرسايل.
  'whatsapp.familyResolved',
  // ولي أمر مستني رد أكتر من المهلة في وقت الشغل ← tasks بتعمل تصعيد. الرد بيقفله.
  'whatsapp.replyOverdue',
  'whatsapp.replied',
  // المرحلة في respond.io (Lifecycle) اتغيرت من هناك ← pipeline بتقدّم الكارت (للأمام بس).
  'whatsapp.lifecycleChanged',
  // اقتراح طلب ترشيح (تقرير تقدم كويس) ← families بتسجل الطلب وtasks بتعمل المهمة.
  'referral.askSuggested',
  // المرحلة ٤ (لينكات الدفع): لينك اتفتح للأسرة (email بيبعته لو متفعل) · PayPal أكد الدفع ← billing بتعمل «طلب دفعة» مستني تأكيد الإدارة.
  'paylink.opened',
  'paylink.paid',
  // المرحلة ٤: ولي الأمر طلب وقف التواصل (لينك إلغاء الاشتراك في الإيميل) ← families بتعلّم contact_opt_out.
  'family.optOutRequested',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export function isEventName(x: string): x is EventName {
  return (EVENT_NAMES as readonly string[]).includes(x);
}

/**
 * حمولة كل حدث. الحمولة = المعرفات وأقل حقول لازمة عشان الـ handler يقرر — مش نسخة من الصف
 * (الـ handler يقرا الباقي من queries.ts بتاعة الوحدة صاحبة البيانات).
 * الحقول المكتوبة هنا هي الحد الأدنى الملزم. TODO(task N): كل وحدة تضيف حقولها لما تتبني، بنفس الاسم هنا.
 */
export interface EventPayloads {
  'family.created': { familyId: Ulid };
  'family.updated': { familyId: Ulid; fields: string[] };
  'family.stageChanged': { familyId: Ulid; from: StageKey | null; to: StageKey; at: IsoDateTime; source?: 'event' | 'direct' };
  'family.qualified': { familyId: Ulid };
  'family.lost': { familyId: Ulid; reasonKey: string };
  'family.disqualified': { familyId: Ulid; reasonKey: string };
  'family.prioritySuggested': { familyId: Ulid; priority: 'hot' | 'warm' | 'cold'; /** مفتاح من PRIORITY_REASON_KEYS (مفيش نص حر في الأحداث). */ reason: string };
  'family.merged': { targetFamilyId: Ulid; sourceFamilyId: Ulid };
  'family.anonymized': { familyId: Ulid };
  'families.optOutSuppressionBackfilled': { at: IsoDateTime; families: number; rows: number; skipped: number; unrecoverableAnonymized: number; unhashable: number };
  'family.mergeAuditRedaction': { familyId: Ulid; unit: 'subscriptions' | 'pipeline' | 'trials' };
  'trial.booked': { trialId: Ulid; familyId: Ulid; childId: Ulid; teacherId: Ulid; startsAt: IsoDateTime };
  'trial.rescheduled': { trialId: Ulid; familyId: Ulid; newTrialId: Ulid };
  'trial.attended': { trialId: Ulid; familyId: Ulid };
  'trial.noShow': { trialId: Ulid; familyId: Ulid };
  'trial.reportReady': { trialId: Ulid; familyId: Ulid };
  'trial.cancelled': { trialId: Ulid; familyId: Ulid };
  'trial.groupJoined': { trialId: Ulid; familyId: Ulid };
  'trial.offerSent': { trialId: Ulid; familyId: Ulid };
  'subscription.created': { subscriptionId: Ulid; familyId: Ulid; childId: Ulid };
  'subscription.changed': { subscriptionId: Ulid; familyId: Ulid; replacesSubscriptionId: Ulid };
  'subscription.paused': { subscriptionId: Ulid; familyId: Ulid; returnDate: string | null };
  'subscription.resumed': { subscriptionId: Ulid; familyId: Ulid; replacesSubscriptionId?: Ulid };
  'subscription.pauseHold': { subscriptionId: Ulid; familyId: Ulid; pauseId: Ulid; phase: 'warning' | 'ended' };
  'subscription.stopped': { subscriptionId: Ulid; familyId: Ulid; stopReasonKey: string };
  'lesson.held': { lessonId: Ulid; subscriptionId: Ulid; teacherId: Ulid };
  'lesson.absent': { lessonId: Ulid; subscriptionId: Ulid; party: 'student' | 'teacher' };
  // قرار أحمد ٧ ديسمبر ٢٠٢٦: تصحيح حالة حصة اتسجلت غلط (رجوع لـscheduled بسبب مسجّل).
  'lesson.attendance_corrected': { lessonId: Ulid; subscriptionId: Ulid; teacherId: string | null; from: string; to: 'scheduled'; reasonCode: string };
  'lesson.cancelled': { lessonId: Ulid; subscriptionId: Ulid; changedByParty: 'family' | 'teacher' | 'academy' };
  'lesson.rescheduled': {
    lessonId: Ulid;
    subscriptionId: Ulid;
    rescheduledToId: Ulid;
    changedByParty: 'family' | 'teacher' | 'academy';
  };
  /** M-03 (مراجعة PR #8): حصة متولدة اتخطت (open) أو التضارب اتحل/اتلغى — tasks بتفتح أو تقفل مهمة التنسيق. ids ومفاتيح بس. */
  'lesson.generationConflict': { conflictId: Ulid; subscriptionId: Ulid; familyId: Ulid; teacherId: Ulid; status: 'open' | 'resolved' | 'cancelled'; openedAt: IsoDateTime };
  'progressReport.submitted': { reportId: Ulid; subscriptionId: Ulid };
  'progressReport.sent': { reportId: Ulid; familyId: Ulid };
  /** نتيجة إرسال التقرير لولي الأمر: ok = قناة الإرسال قبلت الرسالة. error = مفتاح السبب لو اترفضت (مفيش نص الرسالة). */
  'progressReport.delivery': { reportId: Ulid; ok: boolean; error: string | null };
  'consent.testimonialGiven': { consentId: Ulid; familyId: Ulid; scope: string };
  'consent.testimonialWithdrawn': { consentId: Ulid; familyId: Ulid; scope: string };
  'teacher.nearCapacity': { teacherId: Ulid; usedMinutes: number; maxMinutes: number };
  /** M-06: تعليق طوارئ لملف المدرس (الإدارة/المالك) — core بيقفل الجلسات، وtasks بتعمل مهمة إعادة التوزيع. */
  'teacher.suspended': { teacherId: Ulid; userId: Ulid | null; reasonKey: string; suspendedAt: IsoDateTime };
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  'staff.anonymized': { staffId: Ulid; reasonKey: string };
  'invoice.issued': { invoiceId: Ulid; familyId: Ulid };
  'invoice.overdue': { invoiceId: Ulid; familyId: Ulid };
  'payment.recorded': { paymentId: Ulid; familyId: Ulid; amountMinor: number; currency: string };
  'payment.refunded': { paymentId: Ulid; familyId: Ulid; amountMinor: number; currency: string };
  'task.created': { taskId: Ulid; typeKey: string };
  'task.escalated': { taskId: Ulid };
  /** بند الاستعادة ١: ids بس — مفيش كود ولا نص حر في الحدث. issuedBy = مُصدر الكود (للمطابقة في التنبيه المُعلَّم). */
  'auth.resetCodeIssued': { codeId: Ulid; userId: Ulid; issuedBy: Ulid };
  'auth.resetCodeFlagged': { codeId: Ulid; userId: Ulid; issuedBy: Ulid };
  'whatsapp.messageReceived': { messageId: Ulid; familyId: Ulid | null };
  'whatsapp.windowExpiring': { familyId: Ulid; windowUntil: IsoDateTime };
  'whatsapp.familyResolved': { messageId: Ulid; familyId: Ulid; created: boolean };
  'whatsapp.replyOverdue': { familyId: Ulid; awaitingSince: IsoDateTime };
  'whatsapp.replied': { familyId: Ulid; awaitingSince: IsoDateTime };
  'whatsapp.lifecycleChanged': { familyId: Ulid; stageKey: StageKey };
  'referral.askSuggested': { familyId: Ulid; reportId: Ulid; trigger: 'good_progress' | 'surah_completed' };
  'paylink.opened': { linkId: Ulid; familyId: Ulid; invoiceId: Ulid };
  /** مبلغ وعملة اللي PayPal أكده (مطابق للينك) + رقم العملية عند PayPal (مش بيانات كارت). */
  'paylink.paid': { linkId: Ulid; familyId: Ulid; invoiceId: Ulid; amountMinor: number; currency: string; providerTxnId: string };
  'family.optOutRequested': { familyId: Ulid; source: 'email_unsubscribe' | 'portal' };
}

// ضمان إن الكتالوج والحمولات متطابقين.
type _AllHavePayloads = EventName extends keyof EventPayloads ? true : never;
type _NoExtraPayloads = keyof EventPayloads extends EventName ? true : never;
export const _eventsContractCheck: [_AllHavePayloads, _NoExtraPayloads] = [true, true];

/** حالة سطر الـ outbox. */
export type EventStatus = 'pending' | 'done' | 'failed';

/** أقصى عدد محاولات قبل `failed` نهائي + مهمة تنبيه (CLAUDE.md §٤ بند ٦). */
export const MAX_EVENT_ATTEMPTS = 5;

/** الحدث زي ما الـ handler بيستلمه. */
export interface EventEnvelope<N extends EventName = EventName> {
  id: Ulid;
  name: N;
  payload: EventPayloads[N];
  emittedBy: string;
  at: IsoDateTime;
  attempts: number;
}
