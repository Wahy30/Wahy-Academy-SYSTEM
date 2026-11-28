// الأحداث اللي وحدة trials بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler } from '../../contracts/module';
import { redactAudit } from '../../worker/audit-redaction';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, mergePath } from '../families/queries';

const REDACTED = '[REDACTED]';

/**
 * دمج كارتين: تجارب source بتتنقل للكارت النهائي الحالي (mergePath — مش target من الحدث، دمج متسلسل ممكن يكون اتنفذ).
 * الطفل نفسه اتنقل بوحدة families (نفس الـ id)، فـ child_id مبيتغيرش.
 * لو الكارت النهائي اتدمج بين القراءة والـ commit ← tx.assert بيرفض الـ batch والحدث بيتعاد.
 * لو الكارت النهائي متخفي: خطة المدرس (نص حر) بتتمسح وهي بتتنقل (والـ audit بتاعها).
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const rows = (await env.DB.prepare('SELECT id, report_plan FROM trials WHERE family_id = ?1').bind(S).all<{ id: string; report_plan: string | null }>()).results;
  if (!rows.length) return;
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  const anonymized = await isAnonymized(env.DB, final);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Base handlers.ts:21-25 redacted before the move; queue only in the successful move batch.
  tx.assert(CANONICAL_FAMILY_SQL + (anonymized ? ' AND anonymized_at IS NOT NULL' : ' AND anonymized_at IS NULL'), [final]);
  if (anonymized) tx.emit('family.mergeAuditRedaction', { familyId: final, unit: 'trials' });
  tx.run(
    `UPDATE trials SET family_id = ?2, report_plan = CASE WHEN ?4 = 1 AND report_plan IS NOT NULL THEN '${REDACTED}' ELSE report_plan END, updated_at = ?3
     WHERE family_id = ?1`,
    [S, final, now.toISOString(), anonymized ? 1 : 0],
    { entity: 'trials', entityId: final, action: 'merge', after: { source_family_id: S, rows: rows.length, plans_cleared: anonymized } },
  );
};

/** إخفاء الهوية: خطة المدرس بتتمسح هنا وفي audit_log على الكارت وكل أسلافه؛ التواريخ والحالات التاريخية بتفضل للتقارير. */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Supersedes the blanket status preservation in the base handlers.ts:34 only for future booked trials.
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload, at = now.toISOString();
  // Use the erasure event time so a delayed handler still cancels a trial that was future at erasure.
  const future = "status = 'booked' AND deleted_at IS NULL AND starts_at > ?2";
  const dirty = "report_plan IS NOT NULL AND report_plan <> '" + REDACTED + "'";
  const { results } = await env.DB.prepare(`SELECT id, family_id, updated_at, CASE WHEN ${future} THEN 1 ELSE 0 END AS cancel_booked, CASE WHEN ${dirty} THEN 1 ELSE 0 END AS needs_redaction FROM trials WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId, event.at).all<{ id: string; family_id: string; updated_at: string; cancel_booked: number; needs_redaction: number }>();
  if (!results.length) return;
  await redactAudit(env.DB, { targets: results.map((r) => ({ entity: 'trials', entityId: r.id })), reason: 'family anonymized', actor: tx.actor, userId: null, now });
  if (results.some(r => r.needs_redaction && !r.cancel_booked)) tx.run(
    `UPDATE trials SET report_plan = '${REDACTED}', updated_at = ?3 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND ${dirty} AND NOT (${future})`,
    [familyId, event.at, at],
    { entity: 'trials', entityId: familyId, action: 'anonymize', after: { cleared: ['report_plan'], rows: results.length } },
  );
  for (const r of results.filter(r => r.cancel_booked)) {
    tx.expect('trials', r.id, r.updated_at);
    tx.assert(`SELECT 1 FROM trials WHERE id = ?1 AND ${future} AND family_id = ?3`, [r.id, event.at, r.family_id]);
    tx.run(`UPDATE trials SET status = 'cancelled', report_plan = CASE WHEN report_plan IS NOT NULL THEN '${REDACTED}' ELSE NULL END, updated_at = ?2 WHERE id = ?1`, [r.id, at], {
      entity: 'trials', entityId: r.id, action: 'cancel', before: { status: 'booked' }, after: { status: 'cancelled', reason: 'family_anonymized' },
    });
    tx.emit('trial.cancelled', { trialId: r.id, familyId: r.family_id });
  }
};
