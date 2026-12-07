// tasks — المرحلة ٢: «مستني رد» والتصعيد، طلب الترشيح، تقرير التقدم الشهري (املا/ابعت/متأخر).
import type { DailyHook, EventHandler } from '../../contracts/module';
import { readConfig, readConfigs } from '../../config/read';
import { getFamily, referralAskRecent } from '../families/queries';
import { getProgressReport, subscriptionsMissingReport, unsentReportsBefore } from '../subscriptions/queries';
import { completeOpenTasks, createTask } from './service';

const replyKey = (familyId: string, since: string) => `wa_reply_overdue:${familyId}:${since}`;

/** ولي أمر مستني رد أكتر من المهلة (دقايق شغل) ← مهمة تصعيد لمسؤول الكارت. */
export const onReplyOverdue: EventHandler<'whatsapp.replyOverdue'> = async (event, { env, tx, now }) => {
  const { familyId, awaitingSince } = event.payload;
  const f = await getFamily(env.DB, familyId);
  if (!f) return;
  await createTask(env.DB, tx, {
    scope: 'family', familyId, typeKey: 'escalation', suffix: 'ولي أمر مستني رد', dueAt: now.toISOString(), assigneeId: f.assignee_id,
    dedupeKey: replyKey(familyId, awaitingSince), contact: true,
  }, now);
};

/** اترد عليه ← مهمة التصعيد بتتقفل. */
export const onReplied: EventHandler<'whatsapp.replied'> = async (event, { env, tx, now }) => {
  await completeOpenTasks(env.DB, tx, [replyKey(event.payload.familyId, event.payload.awaitingSince)], 'replied', now);
};

/** تقرير كويس/ختم سورة ← «اطلب ترشيح» (لو مفيش طلب لنفس الأسرة في فترة الانتظار). */
export const onReferralAskSuggested: EventHandler<'referral.askSuggested'> = async (event, { env, tx, now }) => {
  const { familyId, reportId } = event.payload;
  const f = await getFamily(env.DB, familyId);
  if (!f || f.contact_opt_out) return;
  const days = await readConfig(env.DB, 'crm_sales.referral_ask_cooldown_days');
  if (await referralAskRecent(env.DB, familyId, new Date(now.getTime() - days * 86_400_000).toISOString(), reportId)) return;
  await createTask(env.DB, tx, {
    scope: 'family', familyId, typeKey: 'referral_ask', dueAt: new Date(now.getTime() + 2 * 86_400_000).toISOString(), assigneeId: f.assignee_id,
    dedupeKey: `referral_ask:${reportId}`, contact: true,
  }, now);
};

/** المدرس كتب التقرير ← مهمة «ابعت تقرير التقدم» للمتابعة، ومهمة «املا» بتتقفل. */
export const onProgressSubmitted: EventHandler<'progressReport.submitted'> = async (event, { env, tx, now }) => {
  const r = await getProgressReport(env.DB, event.payload.reportId);
  if (!r) return;
  await completeOpenTasks(env.DB, tx, [`progress_report_fill:${r.subscription_id}:${r.month}`], 'submitted', now);
  if (r.send_state === 'sent') return;
  if (r.content_state !== 'approved') return; // مهمة الإرسال بتتفتح بعد الاعتماد، مش على مجرد حفظ المسودة
  const f = await getFamily(env.DB, r.family_id);
  if (!f) return;
  const days = await readConfig(env.DB, 'academic.progress_report_send_days');
  await createTask(env.DB, tx, {
    scope: 'family', familyId: r.family_id, subscriptionId: r.subscription_id, typeKey: 'progress_report_send', suffix: r.month,
    dueAt: new Date(now.getTime() + days * 86_400_000).toISOString(), assigneeId: f.assignee_id, dedupeKey: `progress_report_send:${r.id}`,
  }, now);
};

export const onProgressSent: EventHandler<'progressReport.sent'> = async (event, { env, tx, now }) => {
  await completeOpenTasks(env.DB, tx, [`progress_report_send:${event.payload.reportId}`], 'sent', now);
};

/** يومي: من يوم الملا (settings) لآخر الشهر ← مهمة لكل اشتراك نشط ملوش تقرير؛ والتقارير اللي اتأخر إرسالها ← تصعيد. */
export const progressReportsDaily: DailyHook = async ({ env, tx, now, today }) => {
  const cfg = await readConfigs(env.DB, ['academic.progress_report_fill_day', 'academic.progress_report_send_days']);
  const month = today.slice(0, 7);
  if (Number(today.slice(8, 10)) >= cfg['academic.progress_report_fill_day']) {
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString();
    for (const s of await subscriptionsMissingReport(env.DB, month, 100)) {
      await createTask(env.DB, tx, {
        scope: 'teacher', teacherId: s.teacher_id, subscriptionId: s.id, typeKey: 'progress_report_fill', suffix: month,
        dueAt: lastDay, assigneeId: s.teacher_user_id, dedupeKey: `progress_report_fill:${s.id}:${month}`,
      }, now);
    }
  }
  const late = await unsentReportsBefore(env.DB, new Date(now.getTime() - cfg['academic.progress_report_send_days'] * 86_400_000).toISOString(), 50);
  for (const r of late) {
    await createTask(env.DB, tx, {
      scope: 'family', familyId: r.family_id, typeKey: 'escalation', suffix: 'تقرير تقدم متأخر', dueAt: now.toISOString(), assigneeId: null, dedupeKey: `progress_report_late:${r.id}`,
    }, now);
  }
};
