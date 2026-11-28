// استعلامات قراءة بس من stage_history — وحدات تانية (families للـ cache، reports، tasks) تقدر تستخدمها.
// المرحلة الحالية = آخر سطر في سلسلة الكارت نفسه (CLAUDE.md §٦). السطور المنقولة من كارت اتدمج للتقارير بس.
import type { StageKey } from '../../contracts/types';
import { FINAL_CONVERSION_STAGES, FUNNEL_ORDER, INITIAL_STAGE, MERGE_ACTOR } from './keys';
import { FAMILY_AND_MERGED_SQL } from '../families/queries';

export interface StageHistoryRow {
  id: string;
  family_id: string;
  from_stage_key: StageKey;
  to_stage_key: StageKey;
  reason_key: string | null;
  at: string;
  by_user_id: string | null;
  actor: string;
  note: string | null;
  prev_id: string | null;
  merged_from_family_id: string | null;
  created_at: string;
}

export interface ComputedStage {
  stage_key: StageKey;
  /** آخر انتقال (null = الكارت لسه في المرحلة الأولى من غير أي انتقال). */
  last_history_id: string | null;
  since: string | null;
  lost_reason_key: string | null;
  disqualify_reason_key: string | null;
}

/** شرط «سلسلة الكارت نفسه» (مش منقول من دمج ومش ممسوح). */
const OWN = 'merged_from_family_id IS NULL AND deleted_at IS NULL';

/** آخر سطر = اللي مفيش سطر بيكمّل بعده (السلسلة، مش الترتيب بالوقت — مفيش لبس لو ساعتين اتساووا). */
const TIP = `${OWN} AND NOT EXISTS (SELECT 1 FROM stage_history n WHERE n.prev_id = stage_history.id AND n.merged_from_family_id IS NULL AND n.deleted_at IS NULL)`;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const PREPAYMENT_STAGES=FUNNEL_ORDER.filter(stage=>!(FINAL_CONVERSION_STAGES as readonly StageKey[]).includes(stage));
export const PREPAYMENT_STAGE_SQL=`SELECT 1 WHERE COALESCE((SELECT to_stage_key FROM stage_history WHERE family_id=?1 AND ${TIP}), '${INITIAL_STAGE}') IN (SELECT value FROM json_each(?3))`;
// Moved unchanged from pipeline/handlers.ts so task eligibility and payment conversion share the predicate.
export const NO_PREVIOUS_CONVERSION_SQL = `SELECT 1 WHERE NOT EXISTS (
  SELECT 1 FROM stage_history WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND deleted_at IS NULL
    AND to_stage_key IN (SELECT value FROM json_each(?2))
)`;

function toComputed(r: Pick<StageHistoryRow, 'id' | 'to_stage_key' | 'reason_key' | 'at'> | null): ComputedStage {
  if (!r) return { stage_key: INITIAL_STAGE, last_history_id: null, since: null, lost_reason_key: null, disqualify_reason_key: null };
  return {
    stage_key: r.to_stage_key,
    last_history_id: r.id,
    since: r.at,
    lost_reason_key: r.to_stage_key === 'lost' ? r.reason_key : null,
    disqualify_reason_key: r.to_stage_key === 'disqualified' ? r.reason_key : null,
  };
}

/** المرحلة المحسوبة من stage_history بس — ده اللي الـ cache لازم يساويه. */
export async function computeStage(db: D1Database, familyId: string): Promise<ComputedStage> {
  const r = await db
    .prepare(`SELECT id, to_stage_key, reason_key, at FROM stage_history WHERE family_id = ?1 AND ${TIP}`)
    .bind(familyId)
    .first<StageHistoryRow>();
  return toComputed(r);
}

/** نفس computeStage لكذا كارت في استعلام واحد (الـ Kanban). كارت مش في الرد = لسه في المرحلة الأولى. */
export async function computeStages(db: D1Database, familyIds: string[]): Promise<Map<string, ComputedStage>> {
  const out = new Map<string, ComputedStage>();
  if (!familyIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT id, family_id, to_stage_key, reason_key, at FROM stage_history
       WHERE family_id IN (SELECT value FROM json_each(?1)) AND ${TIP}`,
    )
    .bind(JSON.stringify(familyIds))
    .all<StageHistoryRow>();
  for (const id of familyIds) out.set(id, toComputed(null));
  for (const r of results) out.set(r.family_id, toComputed(r));
  return out;
}

/**
 * شرط لـ tx.assert: الكارت ?1 مش «غير مؤهل» دلوقتي (آخر سطر في سلسلته). مهمة ٦: حجز تجربة لكارت disqualified ممنوع
 * (قرار المالك)، وده بيتفحص تاني جوه الـ batch لو حد نقل الكارت في نفس اللحظة.
 */
export const NOT_DISQUALIFIED_SQL = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM stage_history WHERE family_id = ?1 AND ${TIP} AND to_stage_key = 'disqualified')`;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const TRIAL_REOPEN_ALLOWED_SQL = `SELECT 1 FROM families WHERE id = ?1 AND anonymized_at IS NULL AND (contact_opt_out = 0 OR NOT EXISTS (SELECT 1 FROM stage_history WHERE family_id = ?1 AND ${TIP} AND to_stage_key = 'lost'))`;

/** كل انتقالات الكارت بالترتيب (بما فيها المنقولة من كروت اتدمجت فيه). */
export async function historyOf(db: D1Database, familyId: string): Promise<StageHistoryRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, family_id, from_stage_key, to_stage_key, reason_key, at, by_user_id, actor, note, prev_id, merged_from_family_id, created_at
       FROM stage_history WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY at, id`,
    )
    .bind(familyId)
    .all<StageHistoryRow>();
  return results;
}

/** الكارت وصل للمرحلة دي قبل كده (في سلسلته)؟ */
export async function hasReached(db: D1Database, familyId: string, stage: StageKey): Promise<boolean> {
  const r = await db
    .prepare(`SELECT 1 AS x FROM stage_history WHERE family_id = ?1 AND to_stage_key = ?2 AND ${OWN} LIMIT 1`)
    .bind(familyId, stage)
    .first();
  return r !== null;
}

export interface FunnelCounts {
  /** عدد الأسر (distinct) اللي دخلت كل مرحلة في الفترة — بتاريخ الانتقال. */
  entered: Partial<Record<StageKey, number>>;
  /** التحويل النهائي = أسر وصلت لـ FINAL_CONVERSION_STAGES في الفترة. `subscribed_unpaid` مش منهم. */
  converted: number;
}

/**
 * الفانل بتاريخ الحدث [from, to). بيشمل السطور المنقولة من الدمج (الأسرة بتتعد مرة واحدة بالـ id الجديد).
 * بيستبعد سطر «المرحلة الأبعد» اللي الدمج بيعمله (MERGE_ACTOR) — مش انتقال حقيقي، والانتقال الأصلي متعد خلاص.
 * TODO(مهمة ١١ reports): «بتاريخ أول محادثة» و daily_stats — هنا الأساس بس.
 */
export async function funnelCounts(db: D1Database, fromIso: string, toIso: string): Promise<FunnelCounts> {
  const stages = JSON.stringify(FINAL_CONVERSION_STAGES);
  const [entered, converted] = await db.batch<{ to_stage_key?: StageKey; n: number }>([
    db
      .prepare(
        `SELECT to_stage_key, COUNT(DISTINCT family_id) AS n FROM stage_history
         WHERE deleted_at IS NULL AND actor <> ?3 AND at >= ?1 AND at < ?2 GROUP BY to_stage_key`,
      )
      .bind(fromIso, toIso, MERGE_ACTOR),
    db
      .prepare(
        `SELECT COUNT(DISTINCT family_id) AS n FROM stage_history
         WHERE deleted_at IS NULL AND actor <> ?4 AND at >= ?1 AND at < ?2 AND to_stage_key IN (SELECT value FROM json_each(?3))`,
      )
      .bind(fromIso, toIso, stages, MERGE_ACTOR),
  ]);
  const out: FunnelCounts = { entered: {}, converted: converted!.results[0]?.n ?? 0 };
  for (const r of entered!.results) out.entered[r.to_stage_key!] = r.n;
  return out;
}
