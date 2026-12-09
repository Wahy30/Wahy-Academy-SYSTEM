// وحدة tasks (CLAUDE.md §٨) — نواة مهمة ٦ (قرار نقطة ١): الكاتب الوحيد لـ tasks، والمهام بتتعمل من الأحداث بس.
// دلوقتي: مهام التجارب (تذكير ٢٤س/ساعة، مهلة لينك الجروب، عرض نفس اليوم، إعادة حجز) + hook كل ٥ دقايق للمهلة.
// مهمة ١١ بتكمل عليها (الثابت: الجدول، dedupe_key، المفاتيح): متابعة ١/٣/٧/١٤/٣٠، الإنذار المبكر، مهام النظام،
// القوالب والشاشات لسه لاحقًا؛ B4 slice 1 routes قراءة بس (Q17 UNCONFIRMED).
// ملكية البيانات: tasks (privacy.ts) — title شخصي (بيتمسح بإخفاء الأسرة). الدمج والإخفاء: handlers.ts.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { onPaymentRefunded, onSubscriptionStopped, onLessonOnDeadSubscription } from './business-alerts';
import { onPauseHold, releasedPauseReview } from './pause-holds';
import { onLessonAbsent, onLessonScheduleChanged, onInvoiceOverdue, onPaymentRecorded } from './early-warnings';
import { followupDaily, followupContinuation, FOLLOWUP_JOB } from './followup-cadence';
import { appendSystemNotification } from '../core/notifications';
import { whatsappBusinessReminder } from './system-tasks';
import { onReplyOverdue, onReplied, onReferralAskSuggested, onProgressSubmitted, onProgressSent, progressReportsDaily } from './phase2';
import {
  groupLinkCheck, onFamilyAnonymized, onFamilyMerged, onFamilyUpdated, onLessonGenerationConflict, onTeacherNearCapacity, onTeacherSuspended, onTrialAttended, onTrialBooked, onTrialCancelled, onTrialGroupJoined, onTrialNoShow,
  onTrialOfferSent, onTrialRescheduled, onTrialReopened, onResetCodeFlagged,
} from './handlers';

export const def: ModuleDef = {
  name: 'tasks',
  // تنبيه أمني من جوه ترانزاكشن إجراء: الإشعار بيتكتب بـ appender وحدة core (مالكة الجدول).
  appends: [{ table: 'system_notifications', append: 'core.systemNotification', fn: appendSystemNotification }],
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // ٩ ديسمبر ٢٠٢٦: الإغلاق (complete) على قراءة المهام في الراوتر، والقيد الحقيقي جوه الإجراء —
  // المسؤول عن المهمة يقفلها، وأي كتابة تانية (إنشاء/توزيع/إعادة جدولة) لسه على tasks.write للمالك والإدارة.
  routes: [
    { method: 'GET', path: '/tasks', handler: 'list', permission: 'tasks.read' },
    { method: 'GET', path: '/tasks/:id', handler: 'detail', permission: 'tasks.read' },
    { method: 'POST', path: '/tasks', handler: 'create', permission: 'tasks.write' },
    { method: 'POST', path: '/tasks/:id/assign', handler: 'assign', permission: 'tasks.write' },
    { method: 'POST', path: '/tasks/:id/complete', handler: 'complete', permission: 'tasks.read' },
    { method: 'POST', path: '/tasks/:id/reschedule', handler: 'reschedule', permission: 'tasks.write' },
  ],
  tables: ['tasks', 'notification_queue', 'task_write_requests'],
  emits: [],
  handles: {
    'trial.booked': 'onTrialBooked',
    'family.stageChanged': 'onTrialReopened',
    'trial.rescheduled': 'onTrialRescheduled',
    'trial.cancelled': 'onTrialCancelled',
    'trial.attended': 'onTrialAttended',
    'trial.noShow': 'onTrialNoShow',
    'trial.groupJoined': 'onTrialGroupJoined',
    'trial.offerSent': 'onTrialOfferSent',
    'family.merged': 'onFamilyMerged',
    'family.anonymized': 'onFamilyAnonymized',
    // مهمة ٧: opt-out بيلغي مهام التواصل المفتوحة + تنبيه حد ساعات المدرس.
    'family.updated': 'onFamilyUpdated',
    'teacher.nearCapacity': 'onTeacherNearCapacity',
    // مراجعة PR #8: تضارب التوليد (M-03) + تعليق طوارئ لمدرس (M-06).
    'lesson.generationConflict': 'onLessonGenerationConflict',
    'teacher.suspended': 'onTeacherSuspended',
    'subscription.pauseHold': 'onPauseHold',
    // بند الاستعادة ١: إصدار الكود سجل مراجعة بس (قرار 7 ديسمبر)؛ الحالة الأمنية بس بتنبه.
    'auth.resetCodeFlagged': 'onResetCodeFlagged',
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    'lesson.absent': 'onLessonAbsent',
    'lesson.cancelled': 'onLessonScheduleChanged',
    'lesson.rescheduled': 'onLessonScheduleChanged',
    'invoice.overdue': 'onInvoiceOverdue',
    'payment.recorded': 'onPaymentRecorded',
    // مرحلة ٢
    'whatsapp.replyOverdue': 'onReplyOverdue',
    'whatsapp.replied': 'onReplied',
    'referral.askSuggested': 'onReferralAskSuggested',
    'progressReport.submitted': 'onProgressSubmitted',
    'progressReport.sent': 'onProgressSent',
    // إشعارات الأعمال — المرحلة الأولى (قرار 7 ديسمبر): الجرس + مهمة نظام لكل حدث مالي/إداري.
    'payment.refunded': 'onPaymentRefunded',
    'subscription.stopped': 'onSubscriptionStopped',
    'lesson.held': 'onLessonOnDeadSubscription',
  },
};

export const module: ModuleImpl = {
  def,
  api,
  handlers: {
    onTrialBooked, onTrialRescheduled, onTrialCancelled, onTrialAttended, onTrialNoShow, onTrialGroupJoined, onTrialOfferSent,
    onFamilyMerged, onFamilyAnonymized, onFamilyUpdated, onLessonGenerationConflict, onTeacherNearCapacity, onTeacherSuspended, onPauseHold, onTrialReopened, onResetCodeFlagged,
    onLessonAbsent, onLessonScheduleChanged, onInvoiceOverdue, onPaymentRecorded,
    onReplyOverdue, onReplied, onReferralAskSuggested, onProgressSubmitted, onProgressSent,
    onPaymentRefunded, onSubscriptionStopped, onLessonOnDeadSubscription,
  },
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  daily: { releasedPauseReview, followupDaily, whatsappBusinessReminder, progressReportsDaily },
  jobs: { [FOLLOWUP_JOB]: followupContinuation },
  every5m: { groupLinkCheck, releasedPauseReview },
};
