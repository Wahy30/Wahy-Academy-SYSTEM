// الأحداث اللي وحدة subscriptions بتسمعها + الـ Cron اليومي + job توليد الحصص. كل handler idempotent.
import type { DailyHook, EventHandler, JobRunner, PeriodicHook } from '../../contracts/module';
import { redactAudit } from '../../worker/audit-redaction';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, mergePath } from '../families/queries';
import { cairoToday } from '../../shared/time';
import { ERASED_STOP_REASON, GENERATE_BATCH, GENERATE_JOB } from './keys';
import { generateBatch } from './service';
import { isolateGeneration } from './lesson-generation';
import { autoResume, processPauseHolds } from './pause-service';
import { eraseSubscriptionImports, mergeSubscriptionImports } from './import-privacy';

export const pauseHoldCheck: PeriodicHook = async ({ env, tx, now }) => { await processPauseHolds(env.DB, tx, now); };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const pauseResumeCheck: PeriodicHook = async ({ env, tx, now }) => { await autoResume(env.DB, tx, cairoToday(now), now, 10); };

const REDACTED = '[REDACTED]';

/**
 * دمج كارتين: اشتراكات وحصص وتضاربات source بتتنقل للكارت النهائي الحالي (mergePath). الطفل اتنقل بوحدة families (نفس الـ id).
 * لو الكارت النهائي اتدمج بين القراءة والـ commit ← tx.assert بيرفض والحدث بيتعاد. كارت نهائي متخفي ← النصوص الحرة بتتمسح.
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  await mergeSubscriptionImports({env,tx,now},S);
  const [subsR, lessonsR, conflictsR] = await env.DB.batch([
    env.DB.prepare('SELECT id, stop_note, pause_note FROM subscriptions WHERE family_id = ?1').bind(S),
    env.DB.prepare('SELECT id, note FROM lessons WHERE family_id = ?1').bind(S),
    env.DB.prepare('SELECT id, note FROM lesson_conflicts WHERE family_id = ?1').bind(S),
  ]);
  const subs = subsR!.results as { id: string; stop_note: string | null; pause_note: string | null }[];
  const lessons = lessonsR!.results as { id: string; note: string | null }[];
  const conflicts = conflictsR!.results as { id: string; note: string | null }[];
  if (!subs.length && !lessons.length && !conflicts.length) return;
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  const at = now.toISOString();
  const anonymized = await isAnonymized(env.DB, final);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Old handler policy (base handlers.ts:15-17): finish an already-committed merge even after erasure.
  // Check the observed erasure state in the batch; redaction event is committed with the move, never before it.
  tx.assert(CANONICAL_FAMILY_SQL + (anonymized ? ' AND anonymized_at IS NOT NULL' : ' AND anonymized_at IS NULL'), [final], 'family_changed');
  if (anonymized) tx.emit('family.mergeAuditRedaction', { familyId: final, unit: 'subscriptions' });
  const clear = (col: string) => `${col} = CASE WHEN ?4 = 1 AND ${col} IS NOT NULL THEN '${REDACTED}' ELSE ${col} END`;
  if (subs.length) {
    tx.run(`UPDATE subscriptions SET family_id = ?2, ${clear('stop_note')}, ${clear('pause_note')}, updated_at = ?3 WHERE family_id = ?1`, [S, final, at, anonymized ? 1 : 0], {
      entity: 'subscriptions', entityId: final, action: 'merge', after: { source_family_id: S, rows: subs.length, notes_cleared: anonymized },
    });
  }
  if (lessons.length) {
    tx.run(`UPDATE lessons SET family_id = ?2, ${clear('note')}, updated_at = ?3 WHERE family_id = ?1`, [S, final, at, anonymized ? 1 : 0], {
      entity: 'lessons', entityId: final, action: 'merge', after: { source_family_id: S, rows: lessons.length, notes_cleared: anonymized },
    });
  }
  // مرحلة ٢: تقارير التقدم بتتنقل مع الاشتراكات (ملاحظات المدرس بتتمسح لو النهائي متخفي).
  tx.run(`UPDATE progress_reports SET family_id = ?2, ${clear('teacher_notes')}, updated_at = ?3 WHERE family_id = ?1`, [S, final, at, anonymized ? 1 : 0], {
    entity: 'progress_reports', entityId: final, action: 'merge', after: { source_family_id: S, notes_cleared: anonymized },
  });
  if (conflicts.length) {
    tx.run(`UPDATE lesson_conflicts SET family_id = ?2, ${clear('note')}, updated_at = ?3 WHERE family_id = ?1`, [S, final, at, anonymized ? 1 : 0], {
      entity: 'lesson_conflicts', entityId: final, action: 'merge', after: { source_family_id: S, rows: conflicts.length, notes_cleared: anonymized },
    });
  }
};

/**
 * إخفاء الهوية: النصوص الحرة (ملاحظة الحصة، ملاحظة الإيقاف/الإيقاف المؤقت، ملاحظة حل التضارب) بتتمسح هنا وفي audit_log على
 * الكارت وكل الكروت اللي اتدمجت فيه. المواعيد والحالات والمفاتيح بتفضل للأجور والتقارير.
 */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  await eraseSubscriptionImports({env,tx,now},familyId);
  const [subsR, lessonsR, conflictsR, reportsR] = await env.DB.batch([
    env.DB.prepare(`SELECT id FROM subscriptions WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId),
    env.DB.prepare(`SELECT id FROM lessons WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId),
    env.DB.prepare(`SELECT id FROM lesson_conflicts WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId),
    env.DB.prepare(`SELECT id FROM progress_reports WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId),
  ]);
  const ids = (r: typeof subsR, entity: string) => (r!.results as { id: string }[]).map((x) => ({ entity, entityId: x.id }));
  const targets = [...ids(subsR, 'subscriptions'), ...ids(lessonsR, 'lessons'), ...ids(conflictsR, 'lesson_conflicts'), ...ids(reportsR, 'progress_reports')];
  if (!targets.length) return;
  // M-10: التضاربات المفتوحة بتتقفل (cancelled/family_anonymized) + حدث لكل واحد ← مهمته بتتلغي. مفيش مهام جديدة على كارت متخفي.
  const open = (await env.DB.prepare(
    `SELECT id, subscription_id, family_id, teacher_id, opened_at FROM lesson_conflicts WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND status = 'open' AND deleted_at IS NULL`,
  ).bind(familyId).all<{ id: string; subscription_id: string; family_id: string; teacher_id: string; opened_at: string }>()).results;
  await redactAudit(env.DB, { targets, reason: 'family anonymized', actor: tx.actor, userId: null, now });
  const at = now.toISOString();
  const live = (col: string) => `(${col} IS NOT NULL AND ${col} <> '${REDACTED}')`;
  const set = (col: string) => `${col} = CASE WHEN ${live(col)} THEN '${REDACTED}' ELSE ${col} END`;
  tx.run(
    `UPDATE subscriptions SET ${set('stop_note')}, ${set('pause_note')}, updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND (${live('stop_note')} OR ${live('pause_note')})`,
    [familyId, at],
    { entity: 'subscriptions', entityId: familyId, action: 'anonymize', after: { cleared: ['stop_note', 'pause_note'] } },
  );
  tx.run(
    `UPDATE lessons SET note = '${REDACTED}', updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND ${live('note')}`,
    [familyId, at],
    { entity: 'lessons', entityId: familyId, action: 'anonymize', after: { cleared: ['note'] } },
  );
  // النصوص الحرة في التقرير كلها بتتمسح في نفس الـUPDATE: التريجر بيرفض أي كتابة نص حر بعد إخفاء الهوية،
  // فلو سبنا نقاط الدعم أو خطة الشهر أو سبب التصحيح بنصهم كان الـUPDATE نفسه هيرجع family_anonymized.
  tx.run(
    `UPDATE progress_reports SET teacher_notes = '${REDACTED}', support_points = '${REDACTED}', next_month_plan = '${REDACTED}', correction_reason = '${REDACTED}',
       attendance_json = NULL, metrics_json = NULL, updated_at = ?2
     WHERE family_id IN ${FAMILY_AND_MERGED_SQL}
       AND (${live('teacher_notes')} OR ${live('support_points')} OR ${live('next_month_plan')} OR ${live('correction_reason')}
         OR attendance_json IS NOT NULL OR metrics_json IS NOT NULL)`,
    [familyId, at],
    { entity: 'progress_reports', entityId: familyId, action: 'anonymize', after: { cleared: ['teacher_notes', 'support_points', 'next_month_plan', 'correction_reason', 'attendance_json', 'metrics_json'] } },
  );
  tx.run(
    `UPDATE lesson_conflicts SET note = '${REDACTED}', updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND ${live('note')}`,
    [familyId, at],
    { entity: 'lesson_conflicts', entityId: familyId, action: 'anonymize', after: { cleared: ['note'] } },
  );
  // M-13: الاشتراكات الشغالة (نشطة/موقوفة مؤقتًا) بتتقفل بسبب نظام `erased` من النهارده ← بتسيب ساعات المدرس ومكانه.
  // الحصص اللي اتعملت والدفعات والتواريخ بتفضل للتقارير؛ الحصص المجدولة الجاية بتتشال. مش churn (بند erased_hours).
  const liveSubs = (await env.DB.prepare(
    `SELECT id, family_id, start_date, updated_at FROM subscriptions WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND status IN ('active', 'paused') AND deleted_at IS NULL`,
  ).bind(familyId).all<{ id: string; family_id: string; start_date: string; updated_at: string }>()).results;
  const today = cairoToday(now);
  for (const sub of liveSubs) {
    const end = sub.start_date > today ? sub.start_date : today;
    tx.expect('subscriptions', sub.id, sub.updated_at);
    tx.run(
      `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?3, end_date = ?4, pause_return_date = NULL, updated_at = ?2
       WHERE id = ?1 AND status IN ('active', 'paused')`, // tx.expect فوق بيحرس النسخة؛ مسح الملاحظات في نفس الـ batch بيغيّر updated_at
      [sub.id, at, ERASED_STOP_REASON, end],
      { entity: 'subscriptions', entityId: sub.id, action: 'stop', after: { status: 'stopped', stop_reason_key: ERASED_STOP_REASON, end_date: end } },
    );
    tx.run(
      `UPDATE lessons SET deleted_at = ?2, updated_at = ?2 WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2`,
      [sub.id, at],
      { entity: 'lessons', entityId: sub.id, action: 'drop_future', after: { subscription_id: sub.id, reason: 'family_anonymized' } },
    );
    tx.emit('subscription.stopped', { subscriptionId: sub.id, familyId: sub.family_id, stopReasonKey: ERASED_STOP_REASON });
  }
  if (open.length) {
    tx.run(
      `UPDATE lesson_conflicts SET status = 'cancelled', resolution_key = 'family_anonymized', resolved_at = ?2, updated_at = ?2
       WHERE status = 'open' AND id IN (SELECT value FROM json_each(?1))`,
      [JSON.stringify(open.map((c) => c.id)), at],
      { entity: 'lesson_conflicts', entityId: familyId, action: 'cancel', after: { reason: 'family_anonymized', conflicts: open.length } },
    );
    for (const c of open) {
      tx.emit('lesson.generationConflict', { conflictId: c.id, subscriptionId: c.subscription_id, familyId: c.family_id, teacherId: c.teacher_id, status: 'cancelled', openedAt: c.opened_at });
    }
  }
};

/** الـ Cron اليومي (٥ الفجر القاهرة): الرجوع من الإيقاف المؤقت + job توليد الحصص لأسبوعين (مرة واحدة لو مفيش job شغال). */
export const daily: DailyHook = async ({ env, tx, now, today }) => {
  await autoResume(env.DB, tx, today, now);
  const running = await env.DB.prepare(`SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued', 'running')`).bind(GENERATE_JOB).first();
  if (!running) tx.enqueueJob(GENERATE_JOB, { date: today });
};

/** دفعة توليد (١٠ اشتراكات) — الأثر + الـ cursor في نفس الـ batch. */
export const generateLessons: JobRunner = async (job, { env, tx, now }) => generateBatch(env.DB, tx, job.cursor, now, GENERATE_BATCH);
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
generateLessons.isolate = (job, {env, now}) => isolateGeneration(env.DB, job.cursor, now);

/** H (6 ديسمبر): نتيجة قناة الإرسال (من المحادثات كحدث) ← حالة الإرسال على التقرير. الكاتب الوحيد لـprogress_reports
 *  هو وحدة الاشتراكات، والكتابة في نفس batch الـhandler مع سطر audit. idempotent: تقرير اتبعت مبيتغيرش تاني. */
export const onProgressReportDelivery: EventHandler<'progressReport.delivery'> = async (event, { tx, now }) => {
  const { reportId, ok, error } = event.payload, at = now.toISOString();
  if (ok) tx.run(`UPDATE progress_reports SET send_state = 'sent', send_error = NULL, sent_to_parent_at = ?2, updated_at = ?2 WHERE id = ?1 AND send_state <> 'sent'`,
    [reportId, at], { entity: 'progress_reports', entityId: reportId, action: 'send_result', after: { send_state: 'sent' } });
  else tx.run(`UPDATE progress_reports SET send_state = 'failed', send_error = ?2, updated_at = ?3 WHERE id = ?1 AND send_state <> 'sent'`,
    [reportId, (error ?? 'send_failed').slice(0, 200), at], { entity: 'progress_reports', entityId: reportId, action: 'send_result', after: { send_state: 'failed' } });
};
