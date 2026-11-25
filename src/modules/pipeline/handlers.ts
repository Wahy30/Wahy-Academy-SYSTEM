// الأحداث اللي وحدة pipeline بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler } from '../../contracts/module';
import type { StageKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { redactAudit } from '../../worker/audit-redaction';
import { FUNNEL_ORDER } from './keys';
import { computeStage } from './queries';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, mergePath } from '../families/queries';

/**
 * دمج كارتين (مهمة ٣): انتقالات source بتتنقل لـ target وبتتعلم `merged_from_family_id` (للتقارير بس).
 * قرار مراجعة PR #5 (تجاري مؤقت — مستني تأكيد المالك): target بياخد المرحلة الأبعد في الفانل (FUNNEL_ORDER)،
 * والمرحلة المفتوحة بتكسب على lost/disqualified. لو الاتنين مقفولين، مرحلة target بتفضل.
 * المرحلة الأبعد = سطر جديد في سلسلة target بفاعل MERGE_ACTOR (الفانل بيستبعده — مش انتقال حقيقي).
 * لو حد نقل target في نفس اللحظة: الـ UNIQUE بتاع السلسلة بيرفض الـ batch كله، والـ handler بيتعاد ويحسب تاني.
 * لو الكارت النهائي متخفي: الملاحظات بتتمسح وهي بتتنقل (والـ audit بتاعها)، ومفيش سطر «أبعد مرحلة».
 */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const rows = (await env.DB.prepare('SELECT id, note FROM stage_history WHERE family_id = ?1').bind(S).all<{ id: string; note: string | null }>()).results;
  if (!rows.length) return; // source ملوش انتقالات (أو اتنقلت قبل كده) ← مفيش حاجة تتنقل أو تكسب.
  // مراجعة الأمان نقطة ٣: الكارت النهائي **الحالي** (مش target من الحدث) — دمج متسلسل ممكن يكون اتنفذ قبل الحدث ده.
  // سلسلة أعمق من الحد أو فيها لفّة ← MergeChainError (الحدث بيفشل وبيطلع تنبيه) بدل ما نعتبر كارت وسيط نهائي.
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return; // مش مدموج فعلًا
  // مراجعة ChatGPT (ب): لو final اتدمج في كارت تالت بين القراءة والـ commit ← الـ batch كله يترفض ويتعاد.
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  const anonymized = await isAnonymized(env.DB, final);
  const [src, tgt] = await Promise.all([computeStage(env.DB, S), computeStage(env.DB, final)]);
  const at = now.toISOString();
  const ids = JSON.stringify(rows.map((r) => r.id));
  if (anonymized && rows.some((r) => r.note !== null)) {
    // الكارت النهائي متخفي: الملاحظات بتتمسح هنا وفي audit_log قبل النقل (idempotent لو الـ handler اتعاد).
    await redactAudit(env.DB, {
      targets: rows.map((r) => ({ entity: 'stage_history', entityId: r.id })),
      reason: 'erasure_request',
      actor: tx.actor,
      userId: null,
      now,
    });
  }
  // نقل خطوة بخطوة على السلسلة (S ← P ← … ← final): trigger 0008 بيسمح بالنقل للكارت اللي اتدمج فيه مباشرة بس.
  for (let i = 0; i + 1 < path.length; i++) {
    tx.run(
      `UPDATE stage_history SET family_id = ?2, merged_from_family_id = COALESCE(merged_from_family_id, ?1),
         note = CASE WHEN ?5 = 1 THEN NULL ELSE note END, updated_at = ?3
       WHERE family_id = ?1 AND id IN (SELECT value FROM json_each(?4))`,
      [path[i], path[i + 1], at, ids, anonymized ? 1 : 0],
      { entity: 'stage_history', entityId: final, action: 'merge', after: { source_family_id: S, via: path[i], rows: rows.length, notes_cleared: anonymized } },
    );
  }
  // كارت متخفي: مرحلته متتغيرش (trigger 0011 بيمنع انتقالات جديدة عليه).
  if (anonymized) return;
  const win = furthest(tgt.stage_key, src.stage_key);
  if (win === tgt.stage_key) return;
  const id = ulid();
  tx.run(
    `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL, ?6, NULL, ?7, ?5, ?6, ?5)`,
    [id, final, tgt.stage_key, win, at, tx.actor, tgt.last_history_id],
    { entity: 'stage_history', entityId: id, action: 'create', after: { family_id: final, from_stage_key: tgt.stage_key, to_stage_key: win, merged_from_family_id: S, prev_id: tgt.last_history_id } },
  );
  tx.emit('family.stageChanged', { familyId: final, from: tgt.stage_key, to: win, at });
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
  // مراجعة ChatGPT (ب): الكارت وكل الكروت اللي اتدمجت فيه — سطور ممكن تكون لسه على كارت وسيط (حدث دمج متعالجش).
  const { results } = await env.DB.prepare(`SELECT id FROM stage_history WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId).all<{ id: string }>();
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
    `UPDATE stage_history SET note = NULL, updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND note IS NOT NULL`,
    [familyId, now.toISOString()],
    { entity: 'stage_history', entityId: familyId, action: 'anonymize', after: { cleared: ['note'], rows: results.length } },
  );
};
