// الأحداث اللي وحدة families بتسمعها. كل handler idempotent.
import type { EventHandler } from '../../contracts/module';
import { computeStage } from '../pipeline/queries';
import { mergePath } from './queries';
import { suppressionIdentities, writeSuppression } from './opt-out';
import { recordStageEvent } from './stage-events';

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
  // حدث المرحلة (قرار الأربعة ٣:٤٤ م): سطر append-only بتاريخه ومصدره، ومفتاحه بيمنع التكرار.
  recordStageEvent(env.DB, tx, {
    familyId,
    stageKey: event.payload.to,
    at: event.payload.at,
    source: event.payload.source ?? 'direct',
    externalId: 'stage:' + familyId + ':' + event.payload.to + ':' + event.payload.at,
  });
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

/**
 * المرحلة ٤: ولي الأمر ضغط «إلغاء الاشتراك» من إيميل (أو من البوابة) ← «ماتتواصلوش معايا» على الكارت النهائي (CLAUDE.md §٧ قاعدة ٨).
 * idempotent: لو متعلم قبل كده مبيعملش حاجة. وحدة families هي الكاتب الوحيد للكارت.
 */
export const onOptOutRequested: EventHandler<'family.optOutRequested'> = async (event, { env, tx, now }) => {
  const path = await mergePath(env.DB, event.payload.familyId);
  const id = path[path.length - 1]!;
  const f = await env.DB.prepare('SELECT contact_opt_out, deleted_at, anonymized_at FROM families WHERE id = ?1').bind(id)
    .first<{ contact_opt_out: number; deleted_at: string | null; anonymized_at: string | null }>();
  if (!f || f.deleted_at || f.contact_opt_out === 1) return;
  tx.run('UPDATE families SET contact_opt_out = 1, contact_opt_out_at = COALESCE(contact_opt_out_at, ?2), updated_at = ?2 WHERE id = ?1 AND contact_opt_out = 0', [id, now.toISOString()],
    { entity: 'families', entityId: id, action: 'opt_out', before: { contact_opt_out: false }, after: { contact_opt_out: true, source: event.payload.source } });
  // بند التشديد ٢: كبت بالـ hash بيعيش بعد إخفاء الهوية.
  const fam = await env.DB.prepare('SELECT email FROM families WHERE id = ?1').bind(id).first<{ email: string | null }>();
  const phones = (await env.DB.prepare('SELECT phone_e164 FROM family_contacts WHERE family_id = ?1 AND deleted_at IS NULL AND phone_e164 IS NOT NULL').bind(id).all<{ phone_e164: string }>()).results.map((r) => r.phone_e164);
  writeSuppression(tx, 'messages', await suppressionIdentities({ email: fam?.email ?? null, phones }), id, now.toISOString());
  tx.emit('family.updated', { familyId: id, fields: ['contact_opt_out'] });
};
