// وحدة subscriptions (CLAUDE.md §٨): الباقات، الاشتراك (بسعر متنسخ)، الجدول، الحصص والحضور، المدرس البديل، تغيير/إلغاء الحصة،
// الإيقاف المؤقت والإيقاف، تغيير الباقة كسطر جديد، وتنبيه حد ساعات المدرس، وتضارب التوليد (lesson_conflicts — M-03).
// ملكية البيانات: الكاتب الوحيد لـ packages و subscriptions و schedules و lessons (privacy.ts: subscriptions و lessons subject family —
// ملاحظة الحصة شخصية). price_list: الجدول اتعمل هنا (migration 0016 + seed) والكاتب بتاعه billing (مهمة ٩) — هنا قراءة بس.
// progress_reports (مرحلة ٢): progress.ts.
// الدمج والإخفاء: handlers.ts. المهام (حد الساعات) في وحدة tasks من الحدث. مفيش مهام تواصل من هنا.
// الصلاحيات (CLAUDE.md §١١): الإدارة والتنسيق كامل · المبيعات قراءة · التسويق أرقام مجمعة · المدرس طلابه بس + تسجيل الحضور.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { stageSubscription, subscriptionImportStatus, importSubscription } from './import-service';
import { subscriptionImportCleanup } from './import-privacy';
import { GENERATE_JOB } from './keys';
import { scheduledChangesCheck } from './scheduled-changes-hook';
import { daily, generateLessons, onFamilyAnonymized, onFamilyMerged, onProgressReportDelivery, pauseHoldCheck, pauseResumeCheck } from './handlers';

export const def: ModuleDef = {
  name: 'subscriptions',
  routes: [
    { method: 'POST', path: '/imports/:importId/subscriptions', handler: 'stageSubscription', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/subscriptions/:id', handler: 'subscriptionImportStatus', permission: 'imports.manage' },
    { method: 'GET', path: '/subscriptions/packages', handler: 'packages', permission: 'subscriptions.read' },
    // تفعيل/إيقاف بيع باقة — المالك والإدارة (شاشة الباقات والأسعار).
    { method: 'POST', path: '/subscriptions/packages', handler: 'createPackage', permission: 'settings.manage' },
    { method: 'PATCH', path: '/subscriptions/packages/:id', handler: 'setPackageActive', permission: 'settings.manage' },
    // الساعات الشهرية/المضافة/الواقفة (?month=YYYY-MM) — أرقام مجمعة.
    { method: 'GET', path: '/subscriptions/hours', handler: 'hours', permission: 'subscriptions.aggregate' },
    // ٢٣٩أ (٩ ديسمبر ٢٠٢٦): كشف المدرس الشهري — قراءة بس، والأرقام بتقفل زي ملخص الشهر.
    { method: 'GET', path: '/subscriptions/teacher-monthly', handler: 'teacherMonthly', permission: 'teacherReports.read' },
    // ضغط المدرس (?teacher_id=) — تحذير الحجز.
    { method: 'GET', path: '/subscriptions/capacity', handler: 'capacity', permission: 'subscriptions.read' },
    { method: 'GET', path: '/subscriptions/booking/price', handler: 'bookingPrice', permission: 'subscriptions.read' },
    { method: 'GET', path: '/subscriptions/booking/clash', handler: 'bookingClash', permission: 'subscriptions.read' },
    { method: 'GET', path: '/subscriptions', handler: 'list', permission: 'subscriptions.read' },
    { method: 'GET', path: '/subscriptions/:id', handler: 'get', permission: 'subscriptions.read' },
    // محرر التقرير الجديد (عيب R-27/R-69/R-80، ٩ ديسمبر ٢٠٢٦): الشاشة بتتفتح بالاشتراك، والطفل والأسرة والمدرس
    // وأرقام الحصص بتييجوا من الاشتراك نفسه. قراءة بس — الحفظ لسه POST /progress-reports.
    { method: 'GET', path: '/subscriptions/:id/progress-report', handler: 'progressReportContext', permission: 'progressReports.read' },
    { method: 'POST', path: '/subscriptions', handler: 'create', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/change', handler: 'change', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/scheduled-changes', handler: 'scheduleChange', permission: 'subscriptions.write' },
    { method: 'GET', path: '/subscriptions/:id/scheduled-changes', handler: 'scheduledChanges', permission: 'subscriptions.read' },
    { method: 'POST', path: '/subscriptions/scheduled-changes/:id/cancel', handler: 'cancelScheduledChange', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/pause', handler: 'pause', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/resume', handler: 'resume', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/stop', handler: 'stop', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/generate-lessons', handler: 'generateLessonsRoute', permission: 'subscriptions.admin' },
    // توليد حصص بأثر رجعي (7 ديسمبر 2026): معاينة + تنفيذ. التنفيذ مالك/أدمن بس — الفحص في الخدمة.
    { method: 'POST', path: '/subscriptions/:id/backfill/preview', handler: 'backfillPreview', permission: 'subscriptions.write' },
    { method: 'POST', path: '/subscriptions/:id/backfill', handler: 'backfillRun', permission: 'subscriptions.admin' },
    { method: 'GET', path: '/lessons', handler: 'lessons', permission: 'subscriptions.read' },
    { method: 'GET', path: '/lessons/:id', handler: 'lesson', permission: 'subscriptions.read' },
    { method: 'POST', path: '/lessons/:id/attendance', handler: 'attendance', permission: 'subscriptions.attendance' },
    // قرار أحمد ٧ ديسمبر ٢٠٢٦: تصحيح حالة حصة اتسجلت غلط (رجوع لـscheduled بسبب مسجّل) — الخدمة بتشترط نطاق all.
    { method: 'POST', path: '/lessons/:id/status-correction', handler: 'statusCorrection', permission: 'subscriptions.attendance' },
    { method: 'POST', path: '/lessons/:id/substitute', handler: 'substitute', permission: 'subscriptions.write' },
    { method: 'POST', path: '/lessons/:id/join-url', handler: 'joinUrl', permission: 'subscriptions.attendance' },
    { method: 'POST', path: '/lessons/:id/cancel', handler: 'cancelLesson', permission: 'subscriptions.write' },
    { method: 'POST', path: '/lessons/:id/reschedule', handler: 'reschedule', permission: 'subscriptions.write' },
    // M-03: الحصص اللي اتخطت بسبب تضارب وقت التوليد + حلها (تعويض / إعادة توليد / تجاهل).
    { method: 'GET', path: '/lesson-conflicts', handler: 'conflicts', permission: 'subscriptions.read' },
    { method: 'POST', path: '/lesson-conflicts/:id/resolve', handler: 'resolveConflict', permission: 'subscriptions.write' },
    // مرحلة ٢: تقرير التقدم الشهري — المدرس بيكتب لطلابه، المتابعة بتراجع وتبعت.
    { method: 'GET', path: '/progress-reports', handler: 'progressReports', permission: 'progressReports.read' },
    { method: 'GET', path: '/progress-reports/pending', handler: 'progressPending', permission: 'progressReports.read' },
    // ملخص الشهر (٩ ديسمبر ٢٠٢٦): قراءة بس — تغطية + توزيع تقييمات + حضور من الsnapshot + قايمة الناقص.
    { method: 'GET', path: '/progress-reports/monthly', handler: 'progressMonthly', permission: 'progressReports.read' },
    { method: 'GET', path: '/progress-reports/:id', handler: 'progressReportDetail', permission: 'progressReports.read' }, // صفحة الكتابة الكاملة
    { method: 'POST', path: '/progress-reports', handler: 'progressSubmit', permission: 'progressReports.write' },
    // قرار ٩ ديسمبر ٢٠٢٦: الاعتماد صلاحية صريحة (progressReports.approve) لمالك/أدمن بس — قبل كده كان معلن
    // progressReports.review اللي السيلز والمنسق شايلينها للإرسال، والدالة نفسها بتشترط الدور. الإعلان بقى الحارس.
    { method: 'POST', path: '/progress-reports/:id/approve', handler: 'progressReview', permission: 'progressReports.approve' }, // الاعتماد = المشرف الأكاديمي
    { method: 'POST', path: '/progress-reports/:id/review', handler: 'progressReview', permission: 'progressReports.approve' }, // نفس المعالج (اسم قديم)
    { method: 'POST', path: '/progress-reports/:id/correct', handler: 'progressCorrect', permission: 'progressReports.write' },
    { method: 'POST', path: '/progress-reports/:id/send', handler: 'progressSend', permission: 'progressReports.review' },
  ],
  tables: ['packages', 'subscriptions', 'schedules', 'lessons', 'lesson_conflicts', 'import_subscription_rows', 'progress_reports', 'subscription_scheduled_changes'],
  emits: [
    'family.mergeAuditRedaction', 'subscription.created', 'subscription.changed', 'subscription.paused', 'subscription.resumed', 'subscription.stopped', 'subscription.pauseHold',
    'lesson.held', 'lesson.absent', 'lesson.attendance_corrected', 'lesson.cancelled', 'lesson.rescheduled', 'lesson.generationConflict', 'teacher.nearCapacity',
    'progressReport.submitted', 'progressReport.sent', 'referral.askSuggested',
  ],
  handles: {
    'family.merged': 'onFamilyMerged',
    'family.anonymized': 'onFamilyAnonymized',
    'progressReport.delivery': 'onProgressReportDelivery',
  },
};

export const module: ModuleImpl = {
  def,
  api: { ...api, stageSubscription, subscriptionImportStatus },
  handlers: { onFamilyMerged, onFamilyAnonymized, onProgressReportDelivery },
  daily: { pauseHolds: pauseHoldCheck, lessons: daily },
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  every5m: { pauseHolds: pauseHoldCheck, autoResume: pauseResumeCheck, importCleanup: subscriptionImportCleanup, scheduledChanges: scheduledChangesCheck },
  jobs: { [GENERATE_JOB]: generateLessons, 'imports.subscription': importSubscription },
};
