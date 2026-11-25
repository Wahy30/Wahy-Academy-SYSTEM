// الأحداث اللي وحدة pipeline بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler } from '../../contracts/module';
import { redactAudit } from '../../worker/audit-redaction';

/**
 * دمج كارتين (مهمة ٣): انتقالات source بتتنقل لـ target وبتتعلم `merged_from_family_id`.
 * بتفضل للتقارير (الأسرة بتتعد مرة واحدة بالـ id الجديد)، ومبتغيرش مرحلة target الحالية.
 * TODO(قرار المالك): لو source كان أبعد في الفانل (مثلًا paid) هل target ياخد المرحلة الأبعد تلقائي؟ لحد القرار: لأ.
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const { sourceFamilyId: S, targetFamilyId: T } = event.payload;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1').bind(S).first<{ n: number }>();
  if (!n?.n) return;
  const at = now.toISOString();
  tx.run(
    `UPDATE stage_history SET family_id = ?2, merged_from_family_id = COALESCE(merged_from_family_id, ?1), updated_at = ?3 WHERE family_id = ?1`,
    [S, T, at],
    { entity: 'stage_history', entityId: T, action: 'merge', after: { source_family_id: S, rows: n.n } },
  );
};

/** إخفاء الهوية: الملاحظات الحرة على الانتقالات بتتمسح (هنا وفي audit_log). المفاتيح والتواريخ بتفضل للتقارير. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  const { results } = await env.DB.prepare('SELECT id FROM stage_history WHERE family_id = ?1').bind(familyId).all<{ id: string }>();
  if (!results.length) return;
  // audit_log الأول (idempotent) — لو الـ handler وقع بعدها، إعادته بتكمل.
  await redactAudit(env.DB, {
    targets: results.map((r) => ({ entity: 'stage_history', entityId: r.id })),
    reason: 'family anonymized',
    actor: tx.actor,
    userId: null,
    now,
  });
  tx.run(
    `UPDATE stage_history SET note = NULL, updated_at = ?2 WHERE family_id = ?1 AND note IS NOT NULL`,
    [familyId, now.toISOString()],
    { entity: 'stage_history', entityId: familyId, action: 'anonymize', after: { cleared: ['note'], rows: results.length } },
  );
};
