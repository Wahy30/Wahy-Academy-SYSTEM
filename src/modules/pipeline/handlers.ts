// الأحداث اللي وحدة pipeline بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler } from '../../contracts/module';
import type { StageKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { redactAudit } from '../../worker/audit-redaction';
import { FUNNEL_ORDER } from './keys';
import { computeStage } from './queries';

/**
 * دمج كارتين (مهمة ٣): انتقالات source بتتنقل لـ target وبتتعلم `merged_from_family_id` (للتقارير بس).
 * قرار مراجعة PR #5 (تجاري مؤقت — مستني تأكيد المالك): target بياخد المرحلة الأبعد في الفانل (FUNNEL_ORDER)،
 * والمرحلة المفتوحة بتكسب على lost/disqualified. لو الاتنين مقفولين، مرحلة target بتفضل.
 * المرحلة الأبعد = سطر جديد في سلسلة target بفاعل MERGE_ACTOR (الفانل بيستبعده — مش انتقال حقيقي).
 * لو حد نقل target في نفس اللحظة: الـ UNIQUE بتاع السلسلة بيرفض الـ batch كله، والـ handler بيتعاد ويحسب تاني.
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const { sourceFamilyId: S, targetFamilyId: T } = event.payload;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM stage_history WHERE family_id = ?1').bind(S).first<{ n: number }>();
  if (!n?.n) return; // source ملوش انتقالات ← مرحلته الأولى، مفيش حاجة تتنقل أو تكسب.
  const [src, tgt] = await Promise.all([computeStage(env.DB, S), computeStage(env.DB, T)]);
  const at = now.toISOString();
  tx.run(
    `UPDATE stage_history SET family_id = ?2, merged_from_family_id = COALESCE(merged_from_family_id, ?1), updated_at = ?3 WHERE family_id = ?1`,
    [S, T, at],
    { entity: 'stage_history', entityId: T, action: 'merge', after: { source_family_id: S, rows: n.n } },
  );
  const win = furthest(tgt.stage_key, src.stage_key);
  if (win === tgt.stage_key) return;
  const id = ulid();
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL, ?6, NULL, ?7, ?5, ?6, ?5)`,
    [id, T, tgt.stage_key, win, at, tx.actor, tgt.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: { family_id: T, from_stage_key: tgt.stage_key, to_stage_key: win, merged_from_family_id: S, prev_id: tgt.last_history_id } },
  );
  tx.emit('family.stageChanged', { familyId: T, from: tgt.stage_key, to: win, at });
};

/** المرحلة الأبعد بين الاتنين: المفتوحة تكسب على المقفولة، وبين المفتوحتين الأبعد في FUNNEL_ORDER. */
export function furthest(target: StageKey, source: StageKey): StageKey {
  const t = FUNNEL_ORDER.indexOf(target);
  const s = FUNNEL_ORDER.indexOf(source);
  if (s < 0) return target; // source مقفول ← target بيفضل (مفتوح أو مقفول)
  if (t < 0) return source; // target مقفول و source مفتوح
  return s > t ? source : target;
}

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
