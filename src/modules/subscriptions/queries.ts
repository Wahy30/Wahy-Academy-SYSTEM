// استعلامات قراءة بس من subscriptions — الوحدات التانية (teachers للحماية، teacher-busy، tasks، reports، billing) بتستخدمها
// بدل ما تقرا الجداول. + قراءة price_list (الكاتب بتاعه billing في مهمة ٩؛ لحد وقتها seed بس).
import type { Authorization } from '../../contracts/api';
import { addDays, CAIRO_TZ as CAIRO, localDate, weekdayOf, zonedToUtc } from '../../shared/time';
import type { DatedRecurring } from '../../shared/recurring';
import { TEACHER_IDS_OF_USER_SQL, teacherScopeWhere } from '../teachers/queries';
import { settingNumber } from '../core/queries';
import { FAMILY_AND_MERGED_SQL } from '../families/queries';
import { BUSY_LESSON_STATUSES, CAPACITY_WARN_PERCENT_DEFAULT, CAPACITY_WARN_PERCENT_SETTING, ERASED_STOP_REASON, SYSTEM_STOP_REASON, type ChangedByParty, type LessonStatus, type SubscriptionStatus } from './keys';

export interface PackageRow {
  id: string;
  key: string;
  lesson_minutes: number;
  lessons_per_week: number;
  active: number;
  updated_at?: string;
}
export interface PriceRow {
  id: string;
  package_id: string;
  currency: string;
  amount: number;
  effective_from: string;
  updated_at: string;
}
export interface SubscriptionRow {
  id: string;
  /** ٠٢٠٧ (٩ ديسمبر ٢٠٢٦): رقم الاشتراك المقروء SUB/YYYY/NNNNN — للعميل؛ الـULID يفضل داخلي. */
  reference: string | null;
  child_id: string;
  family_id: string;
  teacher_id: string;
  package_id: string;
  price_list_id: string | null;
  agreed_amount: number;
  currency: string;
  source: 'manual' | 'import';
  status: SubscriptionStatus;
  start_date: string;
  end_date: string | null;
  paused_at: string | null;
  pause_return_date: string | null;
  pause_id: string | null;
  pause_hold_until: string | null;
  pause_warning_on: string | null;
  pause_warned_at: string | null;
  pause_released_on: string | null;
  stop_reason_key: string | null;
  stop_note: string | null;
  pause_note: string | null;
  replaces_subscription_id: string | null;
  schedule_tz: string;
  lessons_generated_until: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  deleted_at: string | null;
}
export interface ScheduleRow {
  id: string;
  subscription_id: string;
  weekday: number;
  start_local: string;
  tz: string;
}
export interface LessonRow {
  id: string;
  subscription_id: string;
  family_id: string;
  schedule_id: string | null;
  local_date: string | null;
  teacher_id: string;
  starts_at: string;
  duration_min: number;
  status: LessonStatus;
  changed_by_party: ChangedByParty | null;
  rescheduled_to_id: string | null;
  makeup_of_id: string | null;
  note: string | null;
  /** 0091 — رابط الحصة (https). */
  join_url?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

// ---------- الباقات والأسعار ----------

export async function listPackages(db: D1Database): Promise<PackageRow[]> {
  return (await db.prepare('SELECT id, key, lesson_minutes, lessons_per_week, active, updated_at FROM packages WHERE deleted_at IS NULL ORDER BY lesson_minutes, lessons_per_week').all<PackageRow>()).results;
}
export async function getPackage(db: D1Database, id: string): Promise<PackageRow | null> {
  return db.prepare('SELECT id, key, lesson_minutes, lessons_per_week, active FROM packages WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<PackageRow>();
}

/** السعر الساري للباقة والعملة في التاريخ ده (آخر effective_from <= التاريخ). */
export async function currentPrice(db: D1Database, packageId: string, currency: string, onDate: string): Promise<PriceRow | null> {
  return db
    .prepare(
      `SELECT id, package_id, currency, amount, effective_from, updated_at FROM price_list
       WHERE package_id = ?1 AND currency = ?2 AND effective_from <= ?3 AND deleted_at IS NULL ORDER BY effective_from DESC LIMIT 1`,
    )
    .bind(packageId, currency, onDate)
    .first<PriceRow>();
}
/** الأسعار السارية النهارده لكل الباقات (للعرض لمين معاه billing.read). */
export async function currentPrices(db: D1Database, onDate: string): Promise<PriceRow[]> {
  return (
    await db
      .prepare(
        `SELECT id, package_id, currency, amount, effective_from, updated_at FROM price_list pl
         WHERE deleted_at IS NULL AND effective_from <= ?1 AND effective_from = (SELECT MAX(effective_from) FROM price_list x
           WHERE x.package_id = pl.package_id AND x.currency = pl.currency AND x.effective_from <= ?1 AND x.deleted_at IS NULL)`,
      )
      .bind(onDate)
      .all<PriceRow>()
  ).results;
}
/** شرط tx.assert: السعر ?1 لسه هو الساري للباقة ?2 والعملة ?3 في التاريخ ?4 وبنفس القيمة ?5. */
export const PRICE_CURRENT_SQL = `SELECT 1 FROM price_list WHERE id = ?1 AND amount = ?5 AND deleted_at IS NULL AND id = (SELECT id FROM price_list
  WHERE package_id = ?2 AND currency = ?3 AND effective_from <= ?4 AND deleted_at IS NULL ORDER BY effective_from DESC LIMIT 1)`;

// Import-only guards. New imports are open-ended; existing end_date is exclusive.
// Keep the conservative active/paused and same-start checks even for zero-length historical rows.
export const IMPORT_DUPLICATE_SQL = "SELECT 1 FROM subscriptions WHERE child_id=?1 AND package_id=?2 AND deleted_at IS NULL AND (status IN ('active','paused') OR start_date=?3 OR end_date IS NULL OR end_date>?3)";
export const IMPORT_NO_PRICE_MATCH_SQL = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM price_list WHERE amount=?4 AND id=(SELECT id FROM price_list
  WHERE package_id=?1 AND currency=?2 AND effective_from<=?3 AND deleted_at IS NULL ORDER BY effective_from DESC LIMIT 1))`;
export const IMPORT_PACKAGE_SQL = 'SELECT 1 FROM packages WHERE id=?1 AND active=1 AND deleted_at IS NULL AND lesson_minutes=?2 AND lessons_per_week=?3';

// ---------- النطاق ----------

/** المبيعات: الاشتراكات والحصص وتقارير التقدم للأسر المسندة للحساب ده بس (الإسناد من families.assignee_id)، بغض النظر عن نطاق الصلاحية. غير المبيعات: null. */
export function salesFamilyScope(auth: Authorization, alias: string, index?: number): { sql: string; params: unknown[] } | null {
  const p = auth.principal;
  if (p.kind !== 'user' || p.role !== 'sales') return null;
  // Only narrows a read scope the role really has ('all' or 'own'); it never widens a denied or narrower scope.
  if (auth.scope !== 'all' && auth.scope !== 'own') return null;
  return { sql: `${alias}.family_id IN (SELECT id FROM families WHERE assignee_id = ${index ? '?' + index : '?'} AND deleted_at IS NULL)`, params: [p.userId] };
}
/** نطاق الاشتراكات: all ← الكل · own + مدرس ← اشتراكات ملفه · غير كده ← ولا صف. */
export function subscriptionScopeWhere(auth: Authorization, alias = 'subscriptions'): { sql: string; params: unknown[] } {
  const own = salesFamilyScope(auth, alias);
  if (own) return own;
  if (auth.scope === 'all') return { sql: '1 = 1', params: [] };
  const p = auth.principal;
  if (auth.scope === 'own' && p.kind === 'user' && p.role === 'teacher') return { sql: `${alias}.teacher_id IN (${TEACHER_IDS_OF_USER_SQL})`, params: [p.userId] };
  return { sql: '1 = 0', params: [] };
}
/** نطاق الحصص: المدرس (own) ← الحصص اللي هو مدرسها فعلًا (حتى لو بديل). */
export function lessonScopeWhere(auth: Authorization, alias = 'lessons') {
  return subscriptionScopeWhere(auth, alias);
}

export async function getSubscription(db: D1Database, id: string): Promise<SubscriptionRow | null> {
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<SubscriptionRow>();
}
export async function getLesson(db: D1Database, id: string): Promise<LessonRow | null> {
  return db.prepare('SELECT * FROM lessons WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<LessonRow>();
}
export async function schedulesOf(db: D1Database, subscriptionId: string): Promise<ScheduleRow[]> {
  return (await db.prepare('SELECT id, subscription_id, weekday, start_local, tz FROM schedules WHERE subscription_id = ?1 AND deleted_at IS NULL ORDER BY weekday, start_local, id').bind(subscriptionId).all<ScheduleRow>()).results;
}

/** شرط tx.assert: الاشتراك ?1 لسه بحالته ?2 ومتغيرش (?3 = updated_at). */
export const SUBSCRIPTION_UNCHANGED_SQL = 'SELECT 1 FROM subscriptions WHERE id = ?1 AND status = ?2 AND updated_at = ?3 AND deleted_at IS NULL';
/** شرط tx.assert: الحصة ?1 لسه بحالتها ?2 ومتغيرتش (?3). */
export const LESSON_UNCHANGED_SQL = 'SELECT 1 FROM lessons WHERE id = ?1 AND status = ?2 AND updated_at = ?3 AND deleted_at IS NULL';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const RECENT_ATTENDANCE_SQL = `SELECT id,status FROM lessons WHERE subscription_id=?1 AND deleted_at IS NULL AND starts_at<=?2 AND status NOT IN ('cancelled','rescheduled') ORDER BY starts_at DESC,id DESC LIMIT 2`;
export const ABSENCE_EPISODE_SQL = `SELECT COALESCE((SELECT id FROM lessons WHERE subscription_id=?1 AND deleted_at IS NULL AND starts_at<=?2 AND status NOT IN ('cancelled','rescheduled','student_absent') ORDER BY starts_at DESC,id DESC LIMIT 1),'start') AS episode WHERE EXISTS (SELECT 1 FROM subscriptions WHERE id=?1 AND status='active' AND deleted_at IS NULL) AND (SELECT COUNT(*) FROM (${RECENT_ATTENDANCE_SQL}) WHERE status='student_absent')=2`;

// Use the original audited change time, not mutable lesson.updated_at.
const FAMILY_CHANGE_FROM = `FROM lessons l JOIN audit_log a ON a.entity='lessons' AND a.entity_id=l.id AND ((l.status='cancelled' AND a.action='cancel') OR (l.status='rescheduled' AND a.action='reschedule')) WHERE l.deleted_at IS NULL AND l.changed_by_party='family'`;
export async function familyChangeTime(db: D1Database, lessonId: string): Promise<string|null> {
  return (await db.prepare(`SELECT MIN(a.at) AS at ${FAMILY_CHANGE_FROM} AND l.id=?1`).bind(lessonId).first<{at:string|null}>())?.at ?? null;
}
export const FAMILY_CHANGE_WINDOW_SQL = `SELECT l.id,MIN(a.at) AS at ${FAMILY_CHANGE_FROM} AND l.family_id IN ${FAMILY_AND_MERGED_SQL} AND a.at>?2 AND a.at<=?3 GROUP BY l.id ORDER BY at DESC,l.id DESC LIMIT ?4`;

// ---------- «المدرس/الطفل مشغول» (src/worker/teacher-busy.ts) ----------

const BUSY = `(${BUSY_LESSON_STATUSES.map((s) => `'${s}'`).join(', ')})`;
const ENDS_AT = `strftime('%Y-%m-%dT%H:%M:%fZ', starts_at, '+' || duration_min || ' minutes')`;
const LESSON_WINDOW = `deleted_at IS NULL AND status IN ${BUSY} AND id <> ?4 AND starts_at < ?3 AND starts_at >= ?5 AND ${ENDS_AT} > ?2`;

/** الحصص الفعلية (المتولدة والمتأجل ليها) — نفس شكل TRIALS_BUSY. */
export const LESSONS_BUSY = {
  name: 'lessons',
  overlapSql: `SELECT id, starts_at, ${ENDS_AT} AS ends_at FROM lessons WHERE teacher_id = ?1 AND ${LESSON_WINDOW}`,
  childOverlapSql: `SELECT id, starts_at, ${ENDS_AT} AS ends_at FROM lessons
    WHERE subscription_id IN (SELECT id FROM subscriptions WHERE child_id = ?1) AND ${LESSON_WINDOW}`,
};

export type BusyWho = { teacherId: string } | { childId: string };
const whoCol = (who: BusyWho): readonly ['teacher_id' | 'child_id', string] => ('teacherId' in who ? ['teacher_id', who.teacherId] : ['child_id', who.childId]);

interface ProjectionSub {
  sub_id: string;
  status: SubscriptionStatus;
  start_date: string;
  end_date: string | null;
  pause_return_date: string | null;
  lessons_generated_until: string | null;
  lesson_minutes: number;
  sched_id: string;
  weekday: number;
  start_local: string;
  tz: string;
}

const RESERVING = `(status = 'active' OR (status = 'paused' AND pause_released_on IS NULL)) AND deleted_at IS NULL`;
/**
 * لقطة الاشتراكات اللي بتحجز وقت (للمدرس أو الطفل ?1) — id@updated_at@generated_until. ?2 = اللقطة.
 *
 * **مصدر واحد للطرفين (D4، ٩ ديسمبر ٢٠٢٦):** الصفوف من `subscriptions` لوحدها — من غير JOIN على `packages`
 * أو `schedules`. قبل كده الـSQL كان بيقرا `subscriptions` والـJS كان بيقرا INNER JOIN مع الجدول والباقة،
 * فأي اشتراك بيحجز وقت ومفيهوش صف جدول حيّ (أو باقة) كان موجود في لقطة الـSQL وغايب من لقطة الـJS،
 * والشرط كان بيرفض **كل** محاولة إنشاء للمدرس/الطفل ده للأبد برسالة «البيانات اتغيّرت».
 * كمان `updated_at` الفاضي بقى '' في الطرفين: قبل كده الـSQL كان بيرمي الصف (NULL في group_concat) والـJS بيكتب "null".
 */
const reservingSnapshotSql = (col: string) => `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || COALESCE(updated_at, '') || '@' || COALESCE(lessons_generated_until, ''), ',')
  FROM (SELECT id, updated_at, lessons_generated_until FROM subscriptions WHERE ${col} = ?1 AND ${RESERVING} ORDER BY id)), '') = ?2`;

export interface ReservingSnapshotRow { id: string; updated_at: string | null; lessons_generated_until: string | null }

/** نص اللقطة من صفوفها — نفس الترتيب ونفس تعامل الفاضي اللي في `reservingSnapshotSql` بالحرف. */
export const reservingSnapshot = (rows: readonly ReservingSnapshotRow[]) =>
  rows.map((r) => `${r.id}@${r.updated_at ?? ''}@${r.lessons_generated_until ?? ''}`).join(',');

/** صفوف اللقطة: `subscriptions` لوحدها — نفس مصدر شرط الـcommit، مش صفوف الـJOIN. */
export async function reservingSnapshotRows(db: D1Database, who: BusyWho): Promise<ReservingSnapshotRow[]> {
  const [col, id] = whoCol(who);
  return (
    await db
      .prepare(`SELECT id, updated_at, lessons_generated_until FROM subscriptions WHERE ${col} = ?1 AND ${RESERVING} ORDER BY id`)
      .bind(id)
      .all<ReservingSnapshotRow>()
  ).results;
}
export const TEACHER_RESERVING_SNAPSHOT_SQL = reservingSnapshotSql('teacher_id');
export const CHILD_RESERVING_SNAPSHOT_SQL = reservingSnapshotSql('child_id');

/**
 * الجداول اللي بتحجز وقت (للمدرس أو الطفل) + لقطتها **من نفس الصفوف** (H-01): اللي اتفحص هو بالظبط اللي بيتأكد منه وقت الـ commit.
 * (كل اشتراك ليه جدول واحد على الأقل — schedulesInput بيفرض عدد = lessons_per_week ≥ 1.)
 */
export async function reservingRows(db: D1Database, who: BusyWho): Promise<{ rows: (ProjectionSub & { updated_at: string })[]; snapshot: string }> {
  const [col, id] = whoCol(who);
  const rows = (
    await db
      .prepare(
        `SELECT s.id AS sub_id, s.status, s.start_date, s.end_date, s.pause_return_date, s.lessons_generated_until, s.updated_at,
                p.lesson_minutes, sc.id AS sched_id, sc.weekday, sc.start_local, sc.tz
         FROM subscriptions s JOIN packages p ON p.id = s.package_id JOIN schedules sc ON sc.subscription_id = s.id AND sc.deleted_at IS NULL
         WHERE s.${col} = ?1 AND (s.status = 'active' OR (s.status = 'paused' AND s.pause_released_on IS NULL)) AND s.deleted_at IS NULL ORDER BY s.id, sc.id`,
      )
      .bind(id)
      .all<ProjectionSub & { updated_at: string }>()
  ).results;
  // اللقطة من صفوف `subscriptions` لوحدها (D4): صفوف الـJOIN دي للفحص بس، مش للقطعة.
  return { rows, snapshot: reservingSnapshot(await reservingSnapshotRows(db, who)) };
}

/** التاريخ ده (بتوقيت الجدول) لسه متولدش وجوه فترة الاشتراك (ومش في فترة الإيقاف المؤقت)؟ */
export function dateReserved(s: Pick<ProjectionSub, 'status' | 'start_date' | 'end_date' | 'pause_return_date' | 'lessons_generated_until'>, d: string): boolean {
  if (d < s.start_date) return false;
  if (s.end_date && d >= s.end_date) return false;
  if (s.lessons_generated_until && d <= s.lessons_generated_until) return false;
  if (s.status === 'paused' && s.pause_return_date && d < s.pause_return_date) return false;
  return true;
}

/**
 * مواعيد الجداول اللي **لسه متولدتش** حصص (بعد lessons_generated_until) في [start, end) — بتتحسب لكل تاريخ لوحده بتوقيت
 * الجدول. كده تجربة بعد ٣ أسابيع مبتتحجزش فوق ميعاد حصة متكرر لسه متولدش. الـ guard: لقطة الاشتراكات (أي اشتراك
 * جديد/متغير/اتولدله حصص في نفس اللحظة ← الحجز بيترفض كله).
 */
export async function projectSchedules(db: D1Database, who: BusyWho, start: Date, end: Date) {
  const { rows, snapshot } = await reservingRows(db, who);
  const out: { id: string; starts_at: string; ends_at: string }[] = [];
  for (const r of rows) {
    const first = localDate(new Date(start.getTime() - 86_400_000), r.tz);
    const last = localDate(new Date(end.getTime() + 86_400_000), r.tz);
    for (let d = first; d <= last; d = addDays(d, 1)) {
      if (weekdayOf(d) !== r.weekday || !dateReserved(r, d)) continue;
      const s = zonedToUtc(d, r.start_local, r.tz).getTime();
      const e = s + r.lesson_minutes * 60_000;
      if (s < end.getTime() && e > start.getTime()) out.push({ id: `${r.sched_id}:${d}`, starts_at: new Date(s).toISOString(), ends_at: new Date(e).toISOString() });
    }
  }
  const [, id] = whoCol(who);
  const sql = 'teacherId' in who ? TEACHER_RESERVING_SNAPSHOT_SQL : CHILD_RESERVING_SNAPSHOT_SQL;
  return { rows: out, guard: { sql, params: [id, snapshot] } };
}

/** مصدر «مشغول» للمواعيد المتكررة اللي لسه متولدتش. */
export const SCHEDULES_BUSY = { name: 'schedules', project: projectSchedules };

/**
 * الجداول المتكررة اللي بتحجز وقت (للمدرس أو الطفل) — لفحص التضارب على فترات التوقيت (src/shared/recurring.ts) +
 * الفحص الفعلي لكل تاريخ حوالين تغيير التوقيت (`reserved`). + اللقطة من نفس الصفوف (H-01) لـ tx.assert.
 */
export async function reservingRecurring(db: D1Database, who: BusyWho, excludeSubscriptionId?: string): Promise<{ items: DatedRecurring[]; snapshot: string }> {
  const { rows, snapshot } = await reservingRows(db, who);
  const items = rows
    .filter((r) => r.sub_id !== excludeSubscriptionId)
    .map((r) => ({
      ref: `schedule:${r.sched_id}`, weekday: r.weekday, start: r.start_local, minutes: r.lesson_minutes, tz: r.tz,
      reserved: (d: string) => dateReserved({ ...r, lessons_generated_until: null }, d),
    }));
  return { items, snapshot };
}

// ---------- حماية الإتاحة + تعطيل المدرس (teachers) ----------

export interface UpcomingLessonRef {
  id: string;
  schedule_id: string | null;
  subscription_id: string;
  /** المدرس اللي هيدّيها فعلًا (ممكن بديل) ومدرس الاشتراك (M-01: الحصة المتولدة مع بديل = موعد محدد عند البديل). */
  teacher_id: string;
  sub_teacher_id: string;
  starts_at: string;
  duration_min: number;
  updated_at: string;
}
const upcomingSelect = (where: string) => `SELECT x.*, (SELECT teacher_id FROM subscriptions WHERE id = x.subscription_id) AS sub_teacher_id
  FROM (SELECT id, schedule_id, subscription_id, teacher_id, starts_at, duration_min, updated_at FROM lessons WHERE ${where} ORDER BY starts_at, id) x ORDER BY x.starts_at, x.id`;
const UPCOMING_LESSONS_WHERE = `teacher_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2`;
/** الحصص المجدولة الجاية للمدرس (المتولدة + المتأجل ليها). */
export async function upcomingLessons(db: D1Database, teacherId: string, nowIso: string): Promise<UpcomingLessonRef[]> {
  return (await db.prepare(upcomingSelect(UPCOMING_LESSONS_WHERE)).bind(teacherId, nowIso).all<UpcomingLessonRef>()).results;
}
/** لقطة دقيقة للحصص اللي اتفحصت (نفس نمط UPCOMING_BOOKED_SNAPSHOT_SQL). ?3 = اللقطة. */
export const UPCOMING_LESSONS_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || starts_at || '@' || duration_min || '@' || updated_at, ',')
  FROM (SELECT id, starts_at, duration_min, updated_at FROM lessons WHERE ${UPCOMING_LESSONS_WHERE} ORDER BY starts_at, id)), '') = ?3`;
export const lessonsSnapshot = (rows: readonly UpcomingLessonRef[]) => rows.map((r) => `${r.id}@${r.starts_at}@${r.duration_min}@${r.updated_at}`).join(',');

const CHILD_UPCOMING_LESSONS_WHERE = `subscription_id IN (SELECT id FROM subscriptions WHERE child_id = ?1) AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2`;
/** الحصص المجدولة الجاية للطفل (أي مدرس). */
export async function upcomingChildLessons(db: D1Database, childId: string, nowIso: string): Promise<UpcomingLessonRef[]> {
  return (await db.prepare(upcomingSelect(CHILD_UPCOMING_LESSONS_WHERE)).bind(childId, nowIso).all<UpcomingLessonRef>()).results;
}
export const CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || starts_at || '@' || duration_min || '@' || updated_at, ',')
  FROM (SELECT id, starts_at, duration_min, updated_at FROM lessons WHERE ${CHILD_UPCOMING_LESSONS_WHERE} ORDER BY starts_at, id)), '') = ?3`;

/** عدد الاشتراكات النشطة/الموقوفة مؤقتًا على المدرس (تعطيله ممنوع لحد ما تتنقل). */
export async function reservingSubscriptionCount(db: D1Database, teacherId: string): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM subscriptions WHERE teacher_id = ?1 AND ${RESERVING}`).bind(teacherId).first<{ n: number }>())!.n;
}

// ---------- حد ساعات المدرس ----------

/** دقايق الجداول الأسبوعية النشطة (والموقوفة مؤقتًا — راجعة) للمدرس ?1، من غير الاشتراك ?2. */
export const USED_WEEKLY_MINUTES_SQL = `SELECT COALESCE(SUM(p.lesson_minutes), 0) AS n FROM schedules sc
  JOIN subscriptions s ON s.id = sc.subscription_id JOIN packages p ON p.id = s.package_id
  WHERE s.teacher_id = ?1 AND s.id <> ?2 AND (s.status = 'active' OR (s.status = 'paused' AND s.pause_released_on IS NULL)) AND s.deleted_at IS NULL AND sc.deleted_at IS NULL`;
export async function usedWeeklyMinutes(db: D1Database, teacherId: string, excludeSubscriptionId = ''): Promise<number> {
  return (await db.prepare(USED_WEEKLY_MINUTES_SQL).bind(teacherId, excludeSubscriptionId).first<{ n: number }>())!.n;
}
/** شرط tx.assert: الدقايق المستخدمة لسه ?3 (حجزين متزامنين ميعدّوش الحد). */
export const USED_WEEKLY_MINUTES_UNCHANGED_SQL = `SELECT 1 WHERE (${USED_WEEKLY_MINUTES_SQL}) = ?3`;
/** شرط tx.assert (M-05): المدرس ?1 لسه فوق نسبة التحذير ?3 دلوقتي (?2 = '') — حدث متأخر لحد اتنزل تحته ← مفيش مهمة. */
export const TEACHER_NEAR_CAPACITY_SQL = `SELECT 1 FROM teachers WHERE id = ?1 AND (${USED_WEEKLY_MINUTES_SQL}) * 100 >= ?3 * max_weekly_minutes`;
export async function capacityWarnPercent(db: D1Database): Promise<number> {
  return Math.min(100, await settingNumber(db, CAPACITY_WARN_PERCENT_SETTING, CAPACITY_WARN_PERCENT_DEFAULT));
}

// ---------- الساعات (CLAUDE.md §١٢) ----------

/** الساعات الشهرية لباقة: lesson_minutes × lessons_per_week × 52 ÷ 12 ÷ 60. */
export const monthlyHours = (lessonMinutes: number, lessonsPerWeek: number) => (lessonMinutes * lessonsPerWeek * 52) / 12 / 60;
const round2 = (x: number) => Math.round(x * 100) / 100;
function heldMonthBounds(month: string) {
  const ms = `${month}-01`;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { ms, next, from: zonedToUtc(ms, '00:00', CAIRO).toISOString(), to: zonedToUtc(next, '00:00', CAIRO).toISOString() };
}
const HELD_MONTH_FILTER = "deleted_at IS NULL AND status = 'held' AND starts_at >= ?1 AND starts_at < ?2";

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Scope and aggregate in one statement; absent held evidence is null, not an assumed zero.
export async function heldMinutesForTeacher(db: D1Database, auth: Authorization, teacherId: string, month: string) {
  const { from, to } = heldMonthBounds(month), scope = teacherScopeWhere(auth, 't.user_id');
  return db.prepare(`SELECT (SELECT SUM(duration_min) FROM lessons WHERE ${HELD_MONTH_FILTER} AND teacher_id = t.id) AS taught_minutes
    FROM teachers t WHERE t.id = ?3 AND t.deleted_at IS NULL AND ${scope.sql}`)
    .bind(from, to, teacherId, ...scope.params).first<{ taught_minutes: number | null }>();
}

/**
 * تقرير الشهر (YYYY-MM بتوقيت القاهرة) — من تواريخ الاشتراكات (مش الحالة الحالية). end_date exclusive.
 * - الافتتاحي = النشط آخر يوم في الشهر اللي فات · الختامي = النشط آخر يوم في الشهر (الموقوف مؤقتًا محسوب نشط — مكانه محجوز).
 *   ⇒ الافتتاحي + المضاف − الواقف = الختامي (M-04: إيقاف يوم ١ في الشهر بيتعد في الشهر ده).
 * - المضاف = أسر/اشتراكات جديدة (`new`) + زيادة باقة (`upgrades`). الواقف = خسارة فعلية (`lost`، بسبب حقيقي) + تقليل باقة
 *   (`reductions`) — منفصلين (قرار المالك). استبدال `changed` في نفس اليوم = الفرق بس.
 * - churn الساعات (الأساسي) = الواقف ÷ الافتتاحي · churn الطلاب = أطفال وقفوا فعلًا (سبب حقيقي ومفيش اشتراك نشط آخر الشهر)
 *   ÷ الأطفال النشطين أول الشهر — الإيقاف المؤقت والاستبدال `changed` مش churn.
 * - الساعات المحجوزة (الختامي) ≠ اللي اتدرّست فعلًا (حصص held في الشهر) ≠ المفوترة (مهمة ٩ — null لحد وقتها).
 */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export class HoursReportLimitError extends Error {}
export async function hoursReport(db: D1Database, month: string, maxRows?: number) {
  if (maxRows !== undefined && (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 1000)) throw new Error('invalid hours report limit');
  const limit = maxRows === undefined ? -1 : maxRows + 1;
  const { ms, next, from, to } = heldMonthBounds(month);
  const [subs, taught] = await db.batch([
    db
      .prepare(
        `SELECT s.id, s.child_id, s.start_date, s.end_date, s.stop_reason_key, s.replaces_subscription_id, s.pause_released_on, p.lesson_minutes, p.lessons_per_week,
                op.lesson_minutes AS old_minutes, op.lessons_per_week AS old_per_week, o.start_date AS old_start
         FROM subscriptions s JOIN packages p ON p.id = s.package_id
         LEFT JOIN subscriptions o ON o.id = s.replaces_subscription_id LEFT JOIN packages op ON op.id = o.package_id
         WHERE s.deleted_at IS NULL AND s.start_date < ?2 AND (s.end_date IS NULL OR s.end_date >= ?1) LIMIT ?3`,
      )
      .bind(ms, next, limit),
    db
      .prepare(
        `SELECT COALESCE(SUM(duration_min), 0) AS n, COUNT(*) AS count FROM (SELECT duration_min FROM lessons WHERE ${HELD_MONTH_FILTER} LIMIT ?3)`,
      )
      .bind(from, to, limit),
  ]);
  const rows = subs!.results as { id: string; child_id: string; start_date: string; end_date: string | null; stop_reason_key: string | null; replaces_subscription_id: string | null; pause_released_on: string | null; lesson_minutes: number; lessons_per_week: number; old_minutes: number | null; old_per_week: number | null; old_start: string | null }[];
  if (maxRows !== undefined && (rows.length > maxRows || (taught!.results[0] as { count: number }).count > maxRows)) throw new HoursReportLimitError('hours report source limit exceeded');
  const openDay = addDays(ms, -1);
  const closeDay = addDays(next, -1);
  let open = 0, close = 0, reservedClose = 0, fresh = 0, upgrades = 0, lost = 0, lostFromOpen = 0, reductions = 0, reductionsFromOpen = 0, erased = 0;
  let changesCount = 0;
  const openKids = new Set<string>();
  const closeKids = new Set<string>();
  const lostKids = new Set<string>();
  const byReason = new Map<string, { count: number; hours: number }>();
  for (const r of rows) {
    const h = monthlyHours(r.lesson_minutes, r.lessons_per_week);
    const activeOn = (d: string) => r.start_date <= d && (!r.end_date || d < r.end_date);
    if (activeOn(openDay)) (open += h), openKids.add(r.child_id);
    if (activeOn(closeDay)) {
      close += h; closeKids.add(r.child_id);
      if (!r.pause_released_on || closeDay < r.pause_released_on) reservedClose += h;
    }
    if (r.start_date >= ms) {
      if (r.replaces_subscription_id && r.old_minutes !== null) {
        const delta = h - monthlyHours(r.old_minutes, r.old_per_week!);
        if (delta > 0) upgrades += delta;
        else { reductions += -delta; if (r.old_start !== null && r.old_start <= openDay) reductionsFromOpen += -delta; } // churn counts a reduction only when the replaced subscription was in the opening base
      } else fresh += h;
    }
    const endsHere = !!r.end_date && r.end_date >= ms && r.end_date < next;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    if (endsHere && r.stop_reason_key === SYSTEM_STOP_REASON) changesCount++;
    // M-13: اتقفل بإخفاء الهوية ← بند لوحده (مش خسارة ولا churn ولا سبب توقف) عشان الافتتاحي + المضاف − الواقف − الممسوح = الختامي.
    if (endsHere && r.stop_reason_key === ERASED_STOP_REASON) erased += h;
    else if (endsHere && r.stop_reason_key !== SYSTEM_STOP_REASON) {
      lost += h;
      if (activeOn(openDay)) lostFromOpen += h; // churn counts only hours that were in the opening base
      lostKids.add(r.child_id);
      const k = r.stop_reason_key ?? 'other';
      const b = byReason.get(k) ?? { count: 0, hours: 0 };
      b.count++;
      b.hours += h;
      byReason.set(k, b);
    }
  }
  const studentsStopped = [...lostKids].filter((c) => openKids.has(c) && !closeKids.has(c)).length;
  const added = fresh + upgrades;
  const stopped = lost + reductions;
  return {
    month,
    opening_hours: round2(open),
    closing_hours: round2(close),
    added_hours: round2(added),
    new_hours: round2(fresh),
    upgrade_hours: round2(upgrades),
    stopped_hours: round2(stopped),
    lost_hours: round2(lost),
    lost_from_opening_hours: round2(lostFromOpen),
    lost_in_month_hours: round2(lost - lostFromOpen),
    reduction_from_opening_hours: round2(reductionsFromOpen),
    reduction_hours: round2(reductions),
    erased_hours: round2(erased),
    changes_count: changesCount,
    hours_churn_percent: open ? round2(((lostFromOpen + reductionsFromOpen) * 100) / open) : null, // opening-base hours that stopped or were reduced ÷ opening hours; stopped_hours stays the raw total
    students_active_start: openKids.size,
    students_stopped: studentsStopped,
    student_churn_percent: openKids.size ? round2((studentsStopped * 100) / openKids.size) : null,
    reserved_hours: round2(reservedClose),
    taught_hours: round2(((taught!.results[0] as { n: number }).n) / 60),
    billable_hours: null as number | null, // TODO(مهمة ٩): من الفواتير
    small_sample: openKids.size < 20,
    stopped_by_reason: [...byReason.entries()].map(([key, v]) => ({ stop_reason_key: key, count: v.count, hours: round2(v.hours) })).sort((a, b) => b.count - a.count || b.hours - a.hours),
    // للتوافق مع شاشات قديمة (نفس الافتتاحي/الختامي).
    active_hours_start: round2(open),
    active_hours_end: round2(close),
  };
}

// ---------- تضارب التوليد (M-03) ----------

export interface ConflictRow {
  id: string;
  subscription_id: string;
  family_id: string;
  schedule_id: string;
  local_date: string;
  teacher_id: string;
  starts_at: string;
  duration_min: number;
  reason_key: string;
  status: 'open' | 'resolved' | 'cancelled';
  opened_at: string;
  resolution_key: string | null;
  resolved_lesson_id: string | null;
  resolved_at: string | null;
  note: string | null;
  updated_at: string;
}
export async function getConflict(db: D1Database, id: string): Promise<ConflictRow | null> {
  return db.prepare('SELECT * FROM lesson_conflicts WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<ConflictRow>();
}
export async function openConflictsOf(db: D1Database, subscriptionId: string): Promise<ConflictRow[]> {
  return (await db.prepare(`SELECT * FROM lesson_conflicts WHERE subscription_id = ?1 AND status = 'open' AND deleted_at IS NULL ORDER BY id`).bind(subscriptionId).all<ConflictRow>()).results;
}
/** شرط tx.assert: التضاربات المفتوحة للاشتراك ?1 لسه نفس الـ ids (?2 = ids بفصلة) — تضارب اتسجل في نفس اللحظة ← الطلب يتعاد. */
export const OPEN_CONFLICTS_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id, ',') FROM (SELECT id FROM lesson_conflicts
  WHERE subscription_id = ?1 AND status = 'open' AND deleted_at IS NULL ORDER BY id)), '') = ?2`;
/** التضارب ?1 لسه مفتوح بنفس opened_at ?2 (مهمة التنسيق متتفتحش لحدث قديم). */
export const CONFLICT_OPEN_SQL = `SELECT 1 FROM lesson_conflicts WHERE id = ?1 AND status = 'open' AND opened_at = ?2 AND deleted_at IS NULL`;

// ---------- توليد الحصص ----------

/** الاشتراكات اللي محتاجة توليد (حصصها متولدة لأقل من ?1) بعد الـ cursor ?2 — كروت مفتوحة بس. */
export async function subscriptionsNeedingLessons(db: D1Database, until: string, afterId: string, limit: number, today: string): Promise<SubscriptionRow[]> {
  return (
    await db
      .prepare(
        `SELECT s.* FROM subscriptions s JOIN families f ON f.id = s.family_id
         WHERE (s.status = 'active' OR (s.status = 'paused' AND s.pause_released_on IS NULL AND s.pause_hold_until > ?4 AND s.pause_return_date < s.pause_hold_until))
           AND s.deleted_at IS NULL AND s.id > ?2
           AND (s.lessons_generated_until IS NULL OR s.lessons_generated_until < ?1)
           AND f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL
         ORDER BY s.id LIMIT ?3`,
      )
      .bind(until, afterId, limit, today)
      .all<SubscriptionRow>()
  ).results;
}

// Task 7b — commit-time pause snapshot, warning lifecycle and bounded periodic scan.
export const PAUSE_SNAPSHOT_SQL = `SELECT 1 FROM subscriptions WHERE id = ?1 AND updated_at = ?2 AND status = 'paused' AND deleted_at IS NULL
  AND pause_id IS ?3 AND pause_hold_until IS ?4 AND pause_warning_on IS ?5 AND pause_warned_at IS ?6 AND pause_released_on IS ?7 AND pause_return_date IS ?8`;
export const PAUSE_WARNING_PENDING_SQL = `SELECT 1 FROM subscriptions WHERE id = ?1 AND pause_id = ?2 AND status = 'paused' AND deleted_at IS NULL
  AND pause_released_on IS NULL AND pause_warning_on <= ?3 AND pause_hold_until > ?3 AND pause_warned_at IS NOT NULL
  AND (pause_return_date > ?3 OR pause_return_date >= pause_hold_until)`;
export async function pauseHoldCandidates(db: D1Database, today: string, limit: number): Promise<SubscriptionRow[]> {
  return (await db.prepare(`SELECT s.* FROM subscriptions s JOIN families f ON f.id = s.family_id
    WHERE s.status = 'paused' AND s.deleted_at IS NULL AND s.pause_released_on IS NULL
      AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
      AND (s.pause_id IS NULL OR s.pause_hold_until <= ?1 OR (s.pause_warned_at IS NULL AND s.pause_warning_on <= ?1
        AND (s.pause_return_date > ?1 OR s.pause_return_date >= s.pause_hold_until)))
    ORDER BY CASE WHEN s.pause_hold_until <= ?1 THEN 0 WHEN s.pause_id IS NULL THEN 1 ELSE 2 END, s.pause_hold_until, s.id LIMIT ?2`)
    .bind(today, limit).all<SubscriptionRow>()).results;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function releasedPausesNeedingReview(db: D1Database, today: string, limit = 10): Promise<SubscriptionRow[]> {
  return (await db.prepare(`SELECT s.* FROM subscriptions s JOIN families f ON f.id = s.family_id
    WHERE s.status = 'paused' AND s.deleted_at IS NULL AND s.pause_id IS NOT NULL AND s.pause_released_on IS NOT NULL AND s.pause_return_date <= ?1
      AND f.deleted_at IS NULL AND f.anonymized_at IS NULL AND f.merged_into_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.dedupe_key = 'pause_return_review:' || s.pause_id)
    ORDER BY s.pause_return_date, s.id LIMIT ?2`).bind(today, limit).all<SubscriptionRow>()).results;
}

// ===== المرحلة ٢ — فلاتر الشرائح (قراءة بس، بيرجّعوا family_id) =====
/** أسر عندها اشتراك ساري (نشط أو موقوف مؤقتًا) — بيتشالوا من «حضروا تجربة ومشتركوش». */
export const SEGMENT_HAS_LIVE_SUBSCRIPTION_SQL = `SELECT family_id FROM subscriptions WHERE status IN ('active', 'paused') AND deleted_at IS NULL`;
/** ?1 = الحد: اشتراك موقوف مؤقتًا من قبله. */
export const SEGMENT_PAUSED_SINCE_SQL = `SELECT family_id FROM subscriptions WHERE status = 'paused' AND deleted_at IS NULL AND paused_at <= ?1`;
/** ?1 = الحد: وقفوا قبله ومعندهمش اشتراك ساري دلوقتي (الإيقاف بسبب «اتغير» أو «اتخفى» مش منهم). */
export const SEGMENT_STOPPED_SINCE_SQL = `SELECT family_id FROM subscriptions WHERE status = 'stopped' AND deleted_at IS NULL AND stop_reason_key NOT IN ('changed', 'erased')
  GROUP BY family_id HAVING MAX(COALESCE(end_date, updated_at)) <= substr(?1, 1, 10)`;

// ===== المرحلة ٢ — تقرير التقدم الشهري (قراءة) =====
export interface ProgressReportRow {
  id: string; subscription_id: string; family_id: string; child_id: string; teacher_id: string; month: string;
  memorized_from: string | null; memorized_to: string | null; level_key: string | null; rating: number; surah_completed: number;
  teacher_notes: string | null; support_points: string | null; next_month_plan: string | null;
  content_state: 'draft' | 'approved'; send_state: 'not_sent' | 'sent' | 'failed';
  approved_by: string | null; approved_at: string | null; send_error: string | null;
  version: number; supersedes_id: string | null; superseded_by_id: string | null; correction_reason: string | null;
  submitted_at: string; reviewed_by: string | null; reviewed_at: string | null;
  sent_to_parent_at: string | null; sent_by: string | null; created_by: string | null; created_at: string; updated_at: string;
}
/** أرقام التقرير المسحوبة من الحصص — النظام بيحسبها، المدرس مش بيكتبها (قرار 06/12/2026).
 *  الشهر بالتاريخ المحلي للحصة (local_date) لأنه نفس الشهر اللي المدرس بيكتب عنه. */
export interface ReportNumbers {
  attendance: { held: number; student_absent: number; teacher_absent: number; cancelled: number; rescheduled: number; minutes: number };
  metrics: { lessons_total: number };
}
export async function reportNumbers(db: D1Database, subscriptionId: string, month: string): Promise<ReportNumbers> {
  const r = await db.prepare(
    `SELECT
       SUM(CASE WHEN status = 'held' THEN 1 ELSE 0 END) AS held,
       SUM(CASE WHEN status = 'student_absent' THEN 1 ELSE 0 END) AS student_absent,
       SUM(CASE WHEN status = 'teacher_absent' THEN 1 ELSE 0 END) AS teacher_absent,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN status = 'rescheduled' THEN 1 ELSE 0 END) AS rescheduled,
       SUM(CASE WHEN status = 'held' THEN duration_min ELSE 0 END) AS minutes,
       COUNT(*) AS lessons_total
     FROM lessons
     WHERE subscription_id = ?1 AND deleted_at IS NULL
       AND substr(COALESCE(local_date, substr(starts_at, 1, 10)), 1, 7) = ?2`,
  ).bind(subscriptionId, month).first<{ held: number | null; student_absent: number | null; teacher_absent: number | null; cancelled: number | null; rescheduled: number | null; minutes: number | null; lessons_total: number | null }>();
  return {
    attendance: {
      held: r?.held ?? 0, student_absent: r?.student_absent ?? 0, teacher_absent: r?.teacher_absent ?? 0,
      cancelled: r?.cancelled ?? 0, rescheduled: r?.rescheduled ?? 0, minutes: r?.minutes ?? 0,
    },
    metrics: { lessons_total: r?.lessons_total ?? 0 },
  };
}

export const getProgressReport = (db: D1Database, id: string) => db.prepare('SELECT * FROM progress_reports WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<ProgressReportRow>();

/** نص رسالة التقرير لولي الأمر (المحادثات بتبعته). الاسم الأول للطفل بس. */
export async function progressReportMessage(db: D1Database, reportId: string): Promise<{ familyId: string; text: string } | null> {
  const r = await db.prepare(
    `SELECT p.family_id, p.month, p.memorized_from, p.memorized_to, p.rating, p.surah_completed, p.teacher_notes, c.name AS child_name
     FROM progress_reports p JOIN children c ON c.id = p.child_id WHERE p.id = ?1 AND p.deleted_at IS NULL AND p.content_state = 'approved'`,
  ).bind(reportId).first<{ family_id: string; month: string; memorized_from: string | null; memorized_to: string | null; rating: number; surah_completed: number; teacher_notes: string | null; child_name: string | null }>();
  if (!r) return null;
  const first = (r.child_name ?? '').trim().split(/\s+/)[0] || '';
  const lines = [
    `تقرير شهر ${r.month}${first ? ' — ' + first : ''}`,
    r.memorized_from || r.memorized_to ? `الحفظ:${r.memorized_from ? ' من ' + r.memorized_from : ''}${r.memorized_to ? ' إلى ' + r.memorized_to : ''}` : null,
    `التقييم: ${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}`,
    r.surah_completed ? 'ما شاء الله، ختم سورة هذا الشهر.' : null,
    r.teacher_notes && r.teacher_notes !== '[REDACTED]' ? `ملاحظات المدرس: ${r.teacher_notes}` : null,
    'أكاديمية وحي',
  ];
  return { familyId: r.family_id, text: lines.filter(Boolean).join('\n') };
}

/** الاشتراكات النشطة اللي ملهاش تقرير للشهر ده (مهام «املا تقرير التقدم» — للمدرس). الموقوف مؤقتًا مش منهم. */
export async function subscriptionsMissingReport(db: D1Database, month: string, limit = 200) {
  const r = await db.prepare(
    `SELECT s.id, s.family_id, s.teacher_id, t.user_id AS teacher_user_id FROM subscriptions s JOIN teachers t ON t.id = s.teacher_id
     WHERE s.status = 'active' AND s.deleted_at IS NULL AND s.start_date <= ?2
       AND NOT EXISTS (SELECT 1 FROM progress_reports p WHERE p.subscription_id = s.id AND p.month = ?1 AND p.deleted_at IS NULL)
     ORDER BY s.id LIMIT ?3`,
  ).bind(month, month + '-31', limit).all<{ id: string; family_id: string; teacher_id: string; teacher_user_id: string | null }>();
  return r.results;
}
/** تقارير اتكتبت ومتبعتتش من قبل الحد. */
export async function unsentReportsBefore(db: D1Database, beforeIso: string, limit = 100) {
  const r = await db.prepare(`SELECT id, family_id FROM progress_reports WHERE send_state <> 'sent' AND deleted_at IS NULL AND superseded_by_id IS NULL AND submitted_at < ?1 ORDER BY submitted_at LIMIT ?2`)
    .bind(beforeIso, limit).all<{ id: string; family_id: string }>();
  return r.results;
}

/** للمساعد: عدد الاشتراكات حسب الحالة (بصلاحية الدور). */
export async function subscriptionCountsForAssistant(db: D1Database, auth: Authorization) {
  const s = subscriptionScopeWhere(auth);
  const { results } = await db.prepare(`SELECT status, COUNT(*) AS n FROM subscriptions WHERE deleted_at IS NULL AND status IN ('active','paused') AND ${s.sql} GROUP BY status`).bind(...s.params).all<{ status: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.status, r.n]));
}
