// استعلامات قراءة بس من trials — الوحدات التانية (teachers للحماية، tasks، pipeline، reports) بتستخدمها بدل ما تقرا الجدول.
import type { Authorization } from '../../contracts/api';
import { FAMILY_IDS_ASSIGNED_SQL } from '../families/queries';
import { TEACHER_IDS_OF_USER_SQL } from '../teachers/queries';
import { BUSY_TRIAL_STATUSES, type TrialStatus } from './keys';

export interface TrialRow {
  id: string;
  child_id: string;
  family_id: string;
  teacher_id: string;
  starts_at: string;
  duration_min: number;
  status: TrialStatus;
  rescheduled_from_id: string | null;
  group_link_sent_at: string | null;
  group_joined_at: string | null;
  report_level: string | null;
  report_plan: string | null;
  report_lessons_per_week: number | null;
  report_submitted_at: string | null;
  offer_sent_at: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  deleted_at: string | null;
}

const BUSY = `(${BUSY_TRIAL_STATUSES.map((s) => `'${s}'`).join(', ')})`;
/** نهاية التجربة بـ ISO UTC (نفس شكل starts_at) — المقارنة بلحظات UTC. */
const ENDS_AT = `strftime('%Y-%m-%dT%H:%M:%fZ', starts_at, '+' || duration_min || ' minutes')`;

const CHILD_WINDOW = `child_id = ?1 AND deleted_at IS NULL AND status IN ${BUSY} AND id <> ?4
    AND starts_at < ?3 AND starts_at >= ?5 AND ${ENDS_AT} > ?2`;

/**
 * تجربة تانية لنفس الطفل بتتقاطع مع [?2, ?3) — أي مدرس (مراجعة ChatGPT ج). نفس الباراميترات: ?4 استثناء، ?5 lookback.
 * مهمة ٧: حصص الطفل نفسه بقت في نفس الواجهة (`assertChildFree` في teacher-busy — مصدر lessons + الجداول).
 */
export const CHILD_TRIAL_OVERLAP_SQL = `SELECT id FROM trials WHERE ${CHILD_WINDOW}`;

/** مصدر «المدرس/الطفل مشغول» (src/worker/teacher-busy.ts) — الباراميترات موصوفة هناك. */
export const TRIALS_BUSY = {
  name: 'trials',
  overlapSql: `SELECT id, starts_at, ${ENDS_AT} AS ends_at FROM trials
    WHERE teacher_id = ?1 AND deleted_at IS NULL AND status IN ${BUSY} AND id <> ?4
      AND starts_at < ?3 AND starts_at >= ?5 AND ${ENDS_AT} > ?2`,
  childOverlapSql: `SELECT id, starts_at, ${ENDS_AT} AS ends_at FROM trials WHERE ${CHILD_WINDOW}`,
};

/**
 * نطاق الصلاحية على التجارب — الفلترة في الـ query نفسه (CLAUDE.md §١١):
 * all ← الكل · own + مدرس ← تجاربه (teacher_id بتاع ملفه) · own + مبيعات ← تجارب كروتها
 * proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
 * المبيعات حاليًا trials.read/write = all (TASKS.md:96، src/contracts/permissions.ts:124-126)؛ فرع own موجود لو السياسة اتغيرت لاحقًا.
 */
export function trialScopeWhere(auth: Authorization, alias = 'trials'): { sql: string; params: unknown[] } {
  if (auth.scope === 'all') return { sql: '1 = 1', params: [] };
  const p = auth.principal;
  if (auth.scope === 'own' && p.kind === 'user') {
    if (p.role === 'teacher') return { sql: `${alias}.teacher_id IN (${TEACHER_IDS_OF_USER_SQL})`, params: [p.userId] };
    return { sql: `${alias}.family_id IN (${FAMILY_IDS_ASSIGNED_SQL})`, params: [p.userId] };
  }
  return { sql: '1 = 0', params: [] };
}

/** للوحدات التانية: التجربة من غير فلترة صلاحية. */
export async function getTrial(db: D1Database, id: string): Promise<TrialRow | null> {
  return db.prepare('SELECT * FROM trials WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<TrialRow>();
}

/** شرط لـ tx.assert: التجربة ?1 لسه بحالتها ?2 ومتغيرتش (?3 = updated_at). */
export const TRIAL_UNCHANGED_SQL = 'SELECT 1 FROM trials WHERE id = ?1 AND status = ?2 AND updated_at = ?3 AND deleted_at IS NULL';

export interface BookedTrialRef {
  id: string;
  starts_at: string;
  duration_min: number;
  updated_at: string;
}

const UPCOMING_BOOKED_WHERE = `teacher_id = ?1 AND status = 'booked' AND deleted_at IS NULL AND starts_at > ?2`;

/** التجارب المحجوزة الجاية للمدرس (حماية الإتاحة في teachers). */
export async function upcomingBookedTrials(db: D1Database, teacherId: string, nowIso: string): Promise<BookedTrialRef[]> {
  const { results } = await db
    .prepare(`SELECT id, starts_at, duration_min, updated_at FROM trials WHERE ${UPCOMING_BOOKED_WHERE} ORDER BY starts_at, id`)
    .bind(teacherId, nowIso)
    .all<BookedTrialRef>();
  return results;
}

/**
 * لقطة دقيقة (مراجعة ChatGPT M-01) للتجارب اللي اتفحصت بالظبط: id@starts_at@duration_min@updated_at مرتبة.
 * للـ tx.assert في teachers (?3 = اللقطة من نفس الصفوف اللي اتفحصت) — أي حجز/تأجيل/إلغاء/تعديل في نفس اللحظة
 * بيغير اللقطة ← تعديل الإتاحة بيترفض كله (409).
 */
export const UPCOMING_BOOKED_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || starts_at || '@' || duration_min || '@' || updated_at, ',')
  FROM (SELECT id, starts_at, duration_min, updated_at FROM trials WHERE ${UPCOMING_BOOKED_WHERE} ORDER BY starts_at, id)), '') = ?3`;

export const bookedSnapshot = (rows: readonly BookedTrialRef[]) =>
  rows.map((r) => `${r.id}@${r.starts_at}@${r.duration_min}@${r.updated_at}`).join(',');

/**
 * شروط المهام وقت الـ commit (مراجعة ChatGPT على 34e908a) — الأحداث ممكن توصل بالعكس أو بالتزامن،
 * فوحدة tasks بتفحص الحالة الحالية قبل الإنشاء وبتكررها بـ tx.assert جوه نفس الـ batch. ?1 = id التجربة.
 */
/** حضرت والعرض لسه متبعتش. */
export const TRIAL_OFFER_PENDING_SQL = `SELECT 1 FROM trials WHERE id = ?1 AND status = 'attended' AND offer_sent_at IS NULL AND deleted_at IS NULL`;
/** محضرتش ومفيش تجربة بديلة اتحجزت منها. */
export const TRIAL_REBOOK_PENDING_SQL = `SELECT 1 FROM trials WHERE id = ?1 AND status = 'no_show' AND deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM trials r WHERE r.rescheduled_from_id = ?1)`;
/** لسه محجوزة ومحدش دخل الجروب. */
export const TRIAL_GROUP_PENDING_SQL = `SELECT 1 FROM trials WHERE id = ?1 AND status = 'booked' AND group_joined_at IS NULL AND deleted_at IS NULL`;

/** «مستني لينك الجروب» (CLAUDE.md §٧): شارة مشتقة — تجربة محجوزة والأسرة لسه مدخلتش الجروب. */
export const isWaitingGroupLink = (t: Pick<TrialRow, 'status' | 'group_joined_at'>) => t.status === 'booked' && t.group_joined_at === null;

/**
 * مرحلة الجروب (مراجعة ChatGPT ٣): مرحلتين مختلفتين — «اللينك لسه متبعتش» و«اللينك اتبعت والأسرة لسه مدخلتش».
 * null = مش محجوزة (الشارة مش ظاهرة).
 */
export type GroupStage = 'link_pending' | 'join_pending' | 'joined';
export function groupStage(t: Pick<TrialRow, 'status' | 'group_link_sent_at' | 'group_joined_at'>): GroupStage | null {
  if (t.status !== 'booked') return null;
  if (t.group_joined_at) return 'joined';
  return t.group_link_sent_at ? 'join_pending' : 'link_pending';
}

/**
 * معاد مهلة الجروب (قرار مهمة ٦ نقطة ٣): الحجز + N ساعة، بحد أقصى قبل بداية التجربة بـ M دقيقة.
 * لو المعاد عدّى وقت الحجز نفسه ← أول فحص (المعاد = وقت الحجز).
 */
export function groupLinkDeadline(t: Pick<TrialRow, 'created_at' | 'starts_at'>, hours: number, leadMinutes: number): string {
  const created = Date.parse(t.created_at);
  const byBooking = created + hours * 3600_000;
  const byStart = Date.parse(t.starts_at) - leadMinutes * 60_000;
  return new Date(Math.max(created, Math.min(byBooking, byStart))).toISOString();
}

/**
 * تجارب عدّت مهلة الجروب (نفس حساب groupLinkDeadline بالـ SQL): محجوزة، لسه مدخلتش الجروب، والمعاد ≤ ?1.
 * التجارب اللي بدأت من أكتر من يوم مبتترجعش (فات أوانها — المهمة كانت طلعت وقتها لو الفحص اشتغل).
 * ?1 = دلوقتي · ?2 = دلوقتي − N ساعة · ?3 = دلوقتي + M دقيقة · ?4 = دلوقتي − يوم.
 * `excludeSql`: شرط إضافي من الوحدة اللي بتسأل (مثلًا tasks: «مفيش مهمة اتعملت للتجربة دي» على `trials.id`)
 * عشان اللي اتعالج ميرجعش تاني ويزاحم الصفحة.
 */
export async function groupLinkOverdue(db: D1Database, now: Date, hours: number, leadMinutes: number, limit: number, excludeSql = '1 = 1') {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = now.getTime();
  const { results } = await db
    .prepare(
      `SELECT id, family_id, teacher_id, starts_at, created_at FROM trials
       WHERE status = 'booked' AND group_joined_at IS NULL AND deleted_at IS NULL
         AND created_at <= ?1 AND (created_at <= ?2 OR starts_at <= ?3) AND starts_at > ?4 AND ${excludeSql}
       ORDER BY starts_at, id LIMIT ?5`,
    )
    .bind(iso(t), iso(t - hours * 3600_000), iso(t + leadMinutes * 60_000), iso(t - 86400_000), limit)
    .all<Pick<TrialRow, 'id' | 'family_id' | 'teacher_id' | 'starts_at' | 'created_at'>>();
  return results;
}

const CHILD_UPCOMING_WHERE = `child_id = ?1 AND status = 'booked' AND deleted_at IS NULL AND starts_at > ?2`;
/** التجارب المحجوزة الجاية للطفل (مهمة ٧: جدول اشتراك جديد مبيتعملش فوق تجربة للطفل نفسه). */
export async function upcomingChildTrials(db: D1Database, childId: string, nowIso: string): Promise<BookedTrialRef[]> {
  return (await db.prepare(`SELECT id, starts_at, duration_min, updated_at FROM trials WHERE ${CHILD_UPCOMING_WHERE} ORDER BY starts_at, id`).bind(childId, nowIso).all<BookedTrialRef>()).results;
}
/** لقطة دقيقة لنفس الصفوف (?3) — نفس شكل UPCOMING_BOOKED_SNAPSHOT_SQL. */
export const CHILD_UPCOMING_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || starts_at || '@' || duration_min || '@' || updated_at, ',')
  FROM (SELECT id, starts_at, duration_min, updated_at FROM trials WHERE ${CHILD_UPCOMING_WHERE} ORDER BY starts_at, id)), '') = ?3`;

// المرحلة ٢ — فلتر شريحة «حضروا تجربة ومشتركوش من N يوم» (قراءة بس). ?1 = الحد (آخر تجربة حضروها قبله)، بيرجّع family_id.
export const SEGMENT_TRIAL_ATTENDED_SQL = `SELECT t.family_id FROM trials t WHERE t.status = 'attended' AND t.deleted_at IS NULL
  GROUP BY t.family_id HAVING MAX(t.starts_at) <= ?1`;

/** للمساعد: عدد التجارب حسب الحالة في فترة (بصلاحية الدور). */
export async function trialCountsForAssistant(db: D1Database, auth: Authorization, fromIso: string, toIso: string) {
  const s = trialScopeWhere(auth);
  const { results } = await db.prepare(`SELECT status, COUNT(*) AS n FROM trials WHERE starts_at >= ? AND starts_at < ? AND ${s.sql} GROUP BY status`).bind(fromIso, toIso, ...s.params).all<{ status: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.status, r.n]));
}
