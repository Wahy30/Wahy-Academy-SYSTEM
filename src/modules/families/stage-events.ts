// أحداث المراحل (قرار الأربعة ٣:٤٤ م): كل انتقال مرحلة بيتسجل في family_stage_events كمان، append-only،
// بتاريخه (يوم القاهرة) ومصدره، ومفتاح خارجي بيمنع التكرار. الجدول هو مصدر العدّ والقايمة بعد كده.
// الكتابة «بنية تحتية»: السجل الموثّق للانتقال هو stage_history (وعليه audit)، والحدث هنا مشروع مشهد تاني لنفس الواقعة.
import { cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';

export type StageEventSource = 'event' | 'direct' | 'import';

/** مصدر الحدث من الفاعل: الشغل الآلي (مستمع/مهمة/نظام) = حدث حقيقي، وأي حد بشري = مباشر. */
export const sourceOfActor = (actor: string): StageEventSource => /^(handler|job|system):/.test(actor) ? 'event' : 'direct';

/** بيكتب سطر الحدث جوه نفس الـtransaction اللي كتب stage_history. التكرار بيتجاهل (external_id فريد). */
export function recordStageEvent(
  db: D1Database,
  tx: unknown,
  input: { familyId: string; stageKey: string; at: string; source: StageEventSource; externalId: string; createdBy?: string | null },
): void {
  const statement = db
    .prepare(
      `INSERT OR IGNORE INTO family_stage_events (id, family_id, stage_key, event_date, source, external_id, created_by, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
    .bind(ulid(), input.familyId, input.stageKey, cairoToday(new Date(input.at)), input.source, input.externalId, input.createdBy ?? null, input.at);
  (tx as { addInfra: (...stmts: D1PreparedStatement[]) => void }).addInfra(statement);
}
