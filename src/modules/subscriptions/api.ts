// routes وحدة subscriptions → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';
import * as sc from './scheduled-changes';
import { bookingClash as clashCheck } from './booking-clash';
import { isSubscriptionNumberRace } from './create-ops';
import { previewBackfill, runBackfill } from './backfill';

type C = Parameters<RouteHandler>[0];

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const body = (c: C) => readJsonObject(c.req.raw);
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};
const p = (c: C, k: string) => c.req.param(k)!;

export const generateLessonsRoute: RouteHandler = async (c) => c.json(await s.enqueueLessonGeneration(ctx(c)));
// قرار 7 ديسمبر 2026: توليد حصص بأثر رجعي — معاينة الأول (نفس الرقم اللي بيتنفذ)، والتنفيذ مالك/أدمن بس (الفحص في backfill.ts).
export const backfillPreview: RouteHandler = async (c) => c.json(await previewBackfill(ctx(c), p(c, 'id'), await body(c)));
export const backfillRun: RouteHandler = async (c) => c.json(await runBackfill(ctx(c), p(c, 'id'), await body(c)));
export const packages: RouteHandler = async (c) => c.json(await s.packages(ctx(c)));
export const setPackageActive: RouteHandler = async (c) => c.json(await s.setPackageActive(ctx(c), p(c, 'id'), await body(c)));
export const createPackage: RouteHandler = async (c) => c.json(await s.createPackage(ctx(c), await body(c)), 201);
export const list: RouteHandler = async (c) => c.json(await s.list(ctx(c), c.req.query()));
export const hours: RouteHandler = async (c) => c.json(await s.hours(ctx(c), c.req.query()));
export const capacity: RouteHandler = async (c) => c.json(await s.capacity(ctx(c), c.req.query()));
// D1 (٩ ديسمبر ٢٠٢٦): السعر اللي الإنشاء هيستخدمه، للعرض للعلم في فورم الاشتراك.
export const bookingPrice: RouteHandler = async (c) => c.json(await s.bookingPrice(ctx(c), c.req.query()));
// ٩ ديسمبر ٢٠٢٦: تعارض مواعيد الاشتراك الجديد مع مواعيد المدرس والطفل — قبل الحفظ، تحذير مش منع.
export const bookingClash: RouteHandler = async (c) => c.json(await clashCheck(ctx(c), c.req.query()));
export const get: RouteHandler = async (c) => c.json(await s.getOne(ctx(c), p(c, 'id')));
// ٠٢٠٧ (٩ ديسمبر ٢٠٢٦): رقم الاشتراك بيتحجز بفهرس فريد، فلو إنشاءين اتزامنوا على نفس الرقم بيعيد المحاولة
// برقم محسوب من جديد — نفس أسلوب إصدار الفواتير (finance-api confirmInvoiceDraftRoute).
async function withSubscriptionNumberRetry<T>(c: C, run: (context: s.Ctx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const context = ctx(c);
    try {
      return await run(context);
    } catch (e) {
      if (!isSubscriptionNumberRace(e)) throw e;
      if (attempt < 2) {
        context.tx.resetAfterFailedCommit?.();
        continue;
      }
      throw new ApiError('conflict', 'رقم الاشتراك اتصادم مع إنشاء تاني في نفس اللحظة. جرّب تحفظ تاني.', 'record_changed');
    }
  }
}
export const create: RouteHandler = async (c) => {
  const payload = await body(c);
  return c.json(await withSubscriptionNumberRetry(c, (context) => s.create(context, payload)), 201);
};
export const change: RouteHandler = async (c) => {
  const id = p(c, 'id'), payload = await body(c);
  return c.json(await withSubscriptionNumberRetry(c, (context) => s.change(context, id, payload)), 201);
};
export const pause: RouteHandler = async (c) => c.json(await s.pause(ctx(c), p(c, 'id'), await body(c)));
export const resume: RouteHandler = async (c) => c.json(await s.resume(ctx(c), p(c, 'id'), await body(c)));
export const stop: RouteHandler = async (c) => c.json(await s.stop(ctx(c), p(c, 'id'), await body(c)));
export const lessons: RouteHandler = async (c) => c.json(await s.listLessons(ctx(c), c.req.query()));
export const lesson: RouteHandler = async (c) => c.json(await s.getLesson(ctx(c), p(c, 'id')));
export const attendance: RouteHandler = async (c) => c.json(await s.attendance(ctx(c), p(c, 'id'), await body(c)));
export const statusCorrection: RouteHandler = async (c) => c.json(await s.correctLessonStatus(ctx(c), p(c, 'id'), await body(c)));
export const substitute: RouteHandler = async (c) => c.json(await s.substitute(ctx(c), p(c, 'id'), await body(c)));
export const joinUrl: RouteHandler = async (c) => c.json(await s.setJoinUrl(ctx(c), p(c, 'id'), await body(c)));
export const cancelLesson: RouteHandler = async (c) => c.json(await s.cancelLesson(ctx(c), p(c, 'id'), await body(c)));
export const reschedule: RouteHandler = async (c) => c.json(await s.rescheduleLesson(ctx(c), p(c, 'id'), await body(c)), 201);
export const conflicts: RouteHandler = async (c) => c.json(await s.listConflicts(ctx(c), c.req.query()));
export const resolveConflict: RouteHandler = async (c) => c.json(await s.resolveConflict(ctx(c), p(c, 'id'), await body(c)));

// ===== تقرير التقدم الشهري (مرحلة ٢) =====
import * as pr from './progress';
import * as tm from './teacher-monthly';
export const progressReportDetail: RouteHandler = async (c) => c.json(await pr.reportDetail(ctx(c), p(c, 'id')));
// محرر التقرير الجديد بيتفتح بالاشتراك (`?month=YYYY-MM`) — الأسماء والأرقام بتيجي من الاشتراك، مش من عميل فاضي.
export const progressReportContext: RouteHandler = async (c) => c.json(await pr.reportContext(ctx(c), p(c, 'id'), c.req.query()));
export const progressReports: RouteHandler = async (c) => c.json(await pr.listReports(ctx(c), c.req.query()));
export const progressMonthly: RouteHandler = async (c) => c.json(await pr.monthlyProgress(ctx(c), c.req.query()));
export const teacherMonthly: RouteHandler = async (c) => c.json(await tm.teacherMonthly(ctx(c), c.req.query()));
export const progressPending: RouteHandler = async (c) => c.json(await pr.pendingReports(ctx(c)));
export const progressSubmit: RouteHandler = async (c) => c.json(await pr.submitReport(ctx(c), await body(c)), 201);
export const progressReview: RouteHandler = async (c) => c.json(await pr.approveReport(ctx(c), p(c, 'id'), await body(c)));
export const progressCorrect: RouteHandler = async (c) => c.json(await pr.correctReport(ctx(c), p(c, 'id'), await body(c)));
export const progressSend: RouteHandler = async (c) => c.json(await pr.sendReport(ctx(c), p(c, 'id'), await body(c)));

// تاريخ السريان المستقبلي (قرار 7 ديسمبر 2026): جدولة تغيير/إيقاف، إلغاؤها، وسجلها.
export const scheduleChange: RouteHandler = async (c) => c.json(await sc.scheduleChange(ctx(c), p(c, 'id'), await body(c)), 201);
export const cancelScheduledChange: RouteHandler = async (c) => c.json(await sc.cancelScheduledChange(ctx(c), p(c, 'id'), await body(c)));
export const scheduledChanges: RouteHandler = async (c) => c.json({ items: await sc.listScheduledChanges(c.env.DB, p(c, 'id')) });
