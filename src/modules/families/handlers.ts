// الأحداث اللي وحدة families بتسمعها. كل handler idempotent.
import type { EventHandler } from '../../contracts/module';
import { computeStage } from '../pipeline/queries';

/**
 * cache المرحلة (CLAUDE.md §٦: المرحلة الحالية = آخر سطر في stage_history، و families.stage_key cache جنبه).
 * بيعيد الحساب من stage_history نفسه (مش من الحمولة) ← لو الأحداث وصلت بأي ترتيب أو اتعادت، النتيجة واحدة.
 * مبيغيرش updated_at: الـ cache مش تعديل من موظف، فمبيكسرش الـ optimistic check بتاع اللي فاتح الكارت.
 */
export const onStageChanged: EventHandler<'family.stageChanged'> = async (event, { env, tx, now }) => {
  const { familyId } = event.payload;
  const f = await env.DB.prepare('SELECT stage_key, lost_reason_key, disqualify_reason_key, deleted_at FROM families WHERE id = ?1')
    .bind(familyId)
    .first<{ stage_key: string; lost_reason_key: string | null; disqualify_reason_key: string | null; deleted_at: string | null }>();
  if (!f || f.deleted_at) return;
  const c = await computeStage(env.DB, familyId);
  if (f.stage_key === c.stage_key && f.lost_reason_key === c.lost_reason_key && f.disqualify_reason_key === c.disqualify_reason_key) return;
  tx.run(
    `UPDATE families SET stage_key = ?2, lost_reason_key = ?3, disqualify_reason_key = ?4, stage_cached_at = ?5 WHERE id = ?1`,
    [familyId, c.stage_key, c.lost_reason_key, c.disqualify_reason_key, now.toISOString()],
    {
      entity: 'families', entityId: familyId, action: 'stage_cache',
      before: { stage_key: f.stage_key, lost_reason_key: f.lost_reason_key, disqualify_reason_key: f.disqualify_reason_key },
      after: { stage_key: c.stage_key, lost_reason_key: c.lost_reason_key, disqualify_reason_key: c.disqualify_reason_key, history_id: c.last_history_id },
    },
  );
};
