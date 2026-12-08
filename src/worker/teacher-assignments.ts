// «المدرس ده عليه حجوزات جاية؟» — قراءة بس من queries بتاعة trials و subscriptions، لحماية تعطيل الملف أو فك/تعطيل حسابه
// (teachers و core — مراجعة PR #8 M-06). 409 بالعدد + لقطات فاضية جوه نفس الـ batch (حجز في نفس اللحظة ← الطلب بيترفض).
import { ApiError } from '../contracts/api';
import type { HandlerTx } from '../contracts/module';
import { upcomingBookedTrials, UPCOMING_BOOKED_SNAPSHOT_SQL } from '../modules/trials/queries';
import { reservingSubscriptionCount, TEACHER_RESERVING_SNAPSHOT_SQL, upcomingLessons, UPCOMING_LESSONS_SNAPSHOT_SQL } from '../modules/subscriptions/queries';

export async function assignmentCounts(db: D1Database, teacherId: string, now: Date) {
  const nowIso = now.toISOString();
  const [trials, lessons, subscriptions] = await Promise.all([
    upcomingBookedTrials(db, teacherId, nowIso), upcomingLessons(db, teacherId, nowIso), reservingSubscriptionCount(db, teacherId),
  ]);
  return { trials: trials.length, lessons: lessons.length, subscriptions };
}

/** ممنوع لو عليه تجارب محجوزة جاية أو حصص مجدولة جاية أو اشتراكات نشطة/موقوفة مؤقتًا. `hint` = إزاي يتحل. */
export async function assertNoAssignments(db: D1Database, tx: Pick<HandlerTx, 'assert'>, teacherId: string, now: Date, hint: string) {
  const c = await assignmentCounts(db, teacherId, now);
  if (c.trials || c.lessons || c.subscriptions) {
    // الأعداد في حقل `counts` مش في النص: الجملة العربية بتتركّب منها في reason-text، والرسالة الإنجليزية للسجلات بس.
    throw new ApiError('conflict', `affected_trials=${c.trials} affected_lessons=${c.lessons} affected_subscriptions=${c.subscriptions}: ${hint}`, 'teacher_unavailable', undefined, undefined, undefined, { trials: c.trials, lessons: c.lessons, subscriptions: c.subscriptions });
  }
  const nowIso = now.toISOString();
  tx.assert(UPCOMING_BOOKED_SNAPSHOT_SQL, [teacherId, nowIso, '']);
  tx.assert(UPCOMING_LESSONS_SNAPSHOT_SQL, [teacherId, nowIso, '']);
  tx.assert(TEACHER_RESERVING_SNAPSHOT_SQL, [teacherId, '']);
}
