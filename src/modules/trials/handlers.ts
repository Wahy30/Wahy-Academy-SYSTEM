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

/** إخفاء الهوية: خطة المدرس (نص حر) بتتمسح هنا وفي audit_log، على الكارت وكل الكروت اللي اتدمجت فيه. المواعيد والحالات بتفضل للتقارير. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  const { results } = await env.DB.prepare(`SELECT id FROM trials WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId).all<{ id: string }>();
  if (!results.length) return;
  await redactAudit(env.DB, { targets: results.map((r) => ({ entity: 'trials', entityId: r.id })), reason: 'family anonymized', actor: tx.actor, userId: null, now });
  tx.run(
    `UPDATE trials SET report_plan = '${REDACTED}', updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND report_plan IS NOT NULL AND report_plan <> '${REDACTED}'`,
    [familyId, now.toISOString()],
    { entity: 'trials', entityId: familyId, action: 'anonymize', after: { cleared: ['report_plan'], rows: results.length } },
  );
};
