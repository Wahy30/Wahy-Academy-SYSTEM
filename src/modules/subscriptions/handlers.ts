// الأحداث اللي وحدة subscriptions بتسمعها + الـ Cron اليومي + job توليد الحصص. كل handler idempotent.
import type { DailyHook, EventHandler, JobRunner } from '../../contracts/module';
import { redactAudit } from '../../worker/audit-redaction';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, mergePath } from '../families/queries';
import { GENERATE_BATCH, GENERATE_JOB } from './keys';
import { autoResume, generateBatch } from './service';

const REDACTED = '[REDACTED]';

/**
 * دمج كارتين: اشتراكات وحصص source بتتنقل للكارت النهائي الحالي (mergePath). الطفل اتنقل بوحدة families (نفس الـ id).
 * لو الكارت النهائي اتدمج بين القراءة والـ commit ← tx.assert بيرفض والحدث بيتعاد. كارت نهائي متخفي ← ملاحظات الحصص بتتمسح.
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const subs = (await env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE family_id = ?1').bind(S).first<{ n: number }>())!.n;
  const lessons = (await env.DB.prepare('SELECT id, note FROM lessons WHERE family_id = ?1').bind(S).all<{ id: string; note: string | null }>()).results;
  if (!subs && !lessons.length) return;
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  const at = now.toISOString();
  if (subs) {
    tx.run('UPDATE subscriptions SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1', [S, final, at], {
      entity: 'subscriptions', entityId: final, action: 'merge', after: { source_family_id: S, rows: subs },
    });
  }
  if (lessons.length) {
    const anonymized = await isAnonymized(env.DB, final);
    if (anonymized && lessons.some((l) => l.note !== null && l.note !== REDACTED)) {
      await redactAudit(env.DB, { targets: lessons.map((l) => ({ entity: 'lessons', entityId: l.id })), reason: 'erasure_request', actor: tx.actor, userId: null, now });
    }
    tx.run(
      `UPDATE lessons SET family_id = ?2, note = CASE WHEN ?4 = 1 AND note IS NOT NULL THEN '${REDACTED}' ELSE note END, updated_at = ?3 WHERE family_id = ?1`,
      [S, final, at, anonymized ? 1 : 0],
      { entity: 'lessons', entityId: final, action: 'merge', after: { source_family_id: S, rows: lessons.length, notes_cleared: anonymized } },
    );
  }
};

/** إخفاء الهوية: ملاحظة الحصة (نص حر) بتتمسح هنا وفي audit_log على الكارت وكل الكروت اللي اتدمجت فيه. المواعيد والحالات بتفضل للأجور والتقارير. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  const { results } = await env.DB.prepare(`SELECT id FROM lessons WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId).all<{ id: string }>();
  if (!results.length) return;
  await redactAudit(env.DB, { targets: results.map((r) => ({ entity: 'lessons', entityId: r.id })), reason: 'family anonymized', actor: tx.actor, userId: null, now });
  tx.run(
    `UPDATE lessons SET note = '${REDACTED}', updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND note IS NOT NULL AND note <> '${REDACTED}'`,
    [familyId, now.toISOString()],
    { entity: 'lessons', entityId: familyId, action: 'anonymize', after: { cleared: ['note'], rows: results.length } },
  );
};

/** الـ Cron اليومي (٥ الفجر القاهرة): الرجوع من الإيقاف المؤقت + job توليد الحصص لأسبوعين (مرة واحدة لو مفيش job شغال). */
export const daily: DailyHook = async ({ env, tx, now, today }) => {
  await autoResume(env.DB, tx, today, now);
  const running = await env.DB.prepare(`SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued', 'running')`).bind(GENERATE_JOB).first();
  if (!running) tx.enqueueJob(GENERATE_JOB, { date: today });
};

/** دفعة توليد (١٠ اشتراكات) — الأثر + الـ cursor في نفس الـ batch. */
export const generateLessons: JobRunner = async (job, { env, tx, now }) => generateBatch(env.DB, tx, job.cursor, now, GENERATE_BATCH);
