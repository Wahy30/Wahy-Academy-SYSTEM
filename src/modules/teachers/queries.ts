// استعلامات قراءة بس من جداول teachers — الوحدات التانية (trials، subscriptions، reports) بتستخدمها بدل ما تقرا الجداول.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError, type Authorization } from '../../contracts/api';
import { ACTIVE_USER_IDS_SQL } from '../core/queries';
import { addDays, CAIRO_TZ, utcToZoned, weekdayOf, zonedToUtc, type LocalView } from '../../shared/time';

export interface TeacherRow {
  id: string;
  user_id: string | null;
  name: string;
  gender: 'male' | 'female';
  subjects: string;
  languages: string;
  max_weekly_minutes: number;
  active: number;
  default_join_url?: string | null; // 0092
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AvailabilityRow {
  id: string;
  teacher_id: string;
  weekday: number;
  start_local: string;
  end_local: string;
  tz: string;
  /** 0208: نصّي الفترة العابرة لنص الليل ليهم نفس القيمة. NULL = فترة عادية. */
  span_id: string | null;
  updated_at: string;
}

/** الفترة اللي بتتعرض للموظف: نصّي الفترة العابرة سطر واحد، والصف اليتيم بيطلع `broken`. */
export interface AvailabilityPeriod {
  span_id: string | null;
  ids: string[];
  weekday: number;
  start_local: string;
  end_local: string;
  tz: string;
  overnight: boolean;
  broken: boolean;
  updated_at: string;
}

/**
 * التجميع الوحيد (مصدر واحد): الصفوف الخام ← فترات.
 * - صفوف بنفس `span_id` = فترة عابرة واحدة (يومين متتاليين).
 * - صف واحد بـ`span_id` = نص فترة (النص التاني اتمسح) ← `broken: true` وبيتعرض بعلامة، مش بيتخفي.
 */
export function spansOf(rows: readonly AvailabilityRow[]): AvailabilityPeriod[] {
  const groups = new Map<string, AvailabilityRow[]>();
  const out: AvailabilityPeriod[] = [];
  for (const r of rows) {
    if (!r.span_id) {
      out.push({ span_id: null, ids: [r.id], weekday: r.weekday, start_local: r.start_local, end_local: r.end_local, tz: r.tz, overnight: false, broken: false, updated_at: r.updated_at });
      continue;
    }
    const g = groups.get(r.span_id);
    if (g) g.push(r); else groups.set(r.span_id, [r]);
  }
  for (const [span, g] of groups) {
    const first = g.find((r) => r.end_local === '24:00') ?? [...g].sort((a, b) => a.weekday - b.weekday || a.start_local.localeCompare(b.start_local))[0]!;
    const second = g.find((r) => r.id !== first.id);
    const updated = g.map((r) => r.updated_at).sort().at(-1) ?? '';
    out.push(second
      ? { span_id: span, ids: [first.id, second.id], weekday: first.weekday, start_local: first.start_local, end_local: second.end_local, tz: first.tz, overnight: true, broken: false, updated_at: updated }
      : { span_id: span, ids: [first.id], weekday: first.weekday, start_local: first.start_local, end_local: first.end_local, tz: first.tz, overnight: false, broken: true, updated_at: updated });
  }
  return out.sort((a, b) => a.weekday - b.weekday || a.start_local.localeCompare(b.start_local));
}

export interface RateRow {
  id: string;
  teacher_id: string;
  rate_per_hour: number;
  currency: string;
  effective_from: string;
  updated_at: string;
}

/**
 * نطاق الصلاحية على ملفات المدرسين — الفلترة في الـ query نفسه (CLAUDE.md §١١):
 * all ← كل المدرسين · own (المدرس) ← ملفه بس `user_id = :me` · غير كده ← ولا صف.
 */
export function teacherScopeWhere(auth: Authorization, col = 'user_id'): { sql: string; params: unknown[] } {
  if (auth.scope === 'all') return { sql: '1 = 1', params: [] };
  if (auth.scope === 'own' && auth.principal.kind === 'user') return { sql: `${col} = ?`, params: [auth.principal.userId] };
  return { sql: '1 = 0', params: [] };
}

/** الملف لو موجود وجوه النطاق — وإلا not_found (منفرقش بين «مش موجود» و«مش بتاعك»). */
export async function getTeacherScoped(db: D1Database, auth: Authorization, id: string): Promise<TeacherRow> {
  const s = teacherScopeWhere(auth);
  const row = await db
    .prepare(`SELECT * FROM teachers WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`)
    .bind(id, ...s.params)
    .first<TeacherRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return row;
}

/** 0092 — الرابط الافتراضي لكل مدرس (للحصص اللي مفيش عليها رابط خاص). قراءة بس. */
export async function teacherDefaultJoinUrls(db: D1Database, ids: readonly string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const { results } = await db.prepare(`SELECT id, default_join_url FROM teachers WHERE default_join_url IS NOT NULL AND id IN (${uniq.map(() => '?').join(',')})`).bind(...uniq).all<{ id: string; default_join_url: string }>();
  return new Map(results.map((r) => [r.id, r.default_join_url]));
}

/** للوحدات التانية: الملف من غير فلترة صلاحية. */
export async function getTeacher(db: D1Database, id: string): Promise<TeacherRow | null> {
  return db.prepare('SELECT * FROM teachers WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<TeacherRow>();
}

/** ملف المدرس المربوط بالحساب ده (لو فيه). */
export async function teacherIdByUser(db: D1Database, userId: string): Promise<string | null> {
  const r = await db.prepare('SELECT id FROM teachers WHERE user_id = ?1 AND deleted_at IS NULL').bind(userId).first<{ id: string }>();
  return r?.id ?? null;
}

/** شرط لـ tx.assert: الملف ?1 لسه موجود وقت الـ commit. */
export const TEACHER_EXISTS_SQL = 'SELECT 1 FROM teachers WHERE id = ?1 AND deleted_at IS NULL';

/**
 * شرط لـ tx.assert (مراجعة مهمة ٥ — مهمة ٦): المدرس ?1 نشط ومربوط بحساب نشط وقت الـ commit.
 * الحجز بيتأكد منه جوه نفس الـ batch — لو الإدارة عطّلت الملف أو فكت الحساب في نص الطلب ← الحجز كله يترفض.
 */
export const BOOKABLE_TEACHER_SQL = `SELECT 1 FROM teachers WHERE id = ?1 AND active = 1 AND deleted_at IS NULL
  AND user_id IS NOT NULL AND user_id IN (${ACTIVE_USER_IDS_SQL} AND role = 'teacher')
  AND NOT EXISTS (SELECT 1 FROM teacher_suspensions x WHERE x.user_id = teachers.user_id AND x.lifted_at IS NULL AND x.deleted_at IS NULL)`;
// M-12: حساب عليه تعليق طوارئ متشالش (حتى لو اتربط بملف تاني نشط) ← الملف مش قابل للحجز — نفس شرط الدخول.

/**
 * H-03: شرط SQL على `u` (users) للدخول:
 * - الحساب عليه تعليق طوارئ لسه متشالش (سطر في teacher_suspensions بـ lifted_at فاضي) ← مفيش دخول بأي دور — حتى لو الملف
 *   اتفك من الحساب أو اتنقل لحساب تاني أو الدور اتغير (السطر على الحساب نفسه ومبيتكتبش فوقه).
 * - مدرس ملفه (أو ملفاته) كلها متقفلة ← مفيش دخول. حساب مدرس لسه ملوش ملف خالص (ومفيش عليه تعليق) بيدخل عادي (مبيشوفش حاجة).
 * core بتقراه بس (قراءة من queries.ts) — الكتابة في users/user_sessions لسه core لوحدها.
 */
export const TEACHER_LOGIN_ALLOWED_SQL = `(NOT EXISTS (SELECT 1 FROM teacher_suspensions x WHERE x.user_id = u.id AND x.lifted_at IS NULL AND x.deleted_at IS NULL)
  AND (u.role <> 'teacher'
    OR NOT EXISTS (SELECT 1 FROM teachers t WHERE t.user_id = u.id AND t.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM teachers t WHERE t.user_id = u.id AND t.active = 1 AND t.deleted_at IS NULL)))`;

/**
 * H-03: شرط على `u` و`s` (user_sessions): أي جلسة اتعملت قبل (أو في نفس لحظة) أي تعليق للحساب ← ميتة للأبد، من لحظة commit
 * التعليق (نفس الـ batch). رفع التعليق أو نقل الملف مبيرجعهاش: لازم دخول جديد. إلغاء الجلسات بالحدث (auth_version) تنضيف بس.
 */
export const TEACHER_SESSION_VALID_SQL = `NOT EXISTS (SELECT 1 FROM teacher_suspensions x WHERE x.user_id = u.id AND x.suspended_at >= s.created_at)`;

/** شرط لـ tx.assert: فترة الإتاحة ?1 للمدرس ?2 لسه زي ما اتقرت (?3 = updated_at) — الحجز اتعمل جوه فترات متغيرتش. */
export const SLOT_UNCHANGED_SQL = 'SELECT 1 FROM teacher_availability WHERE id = ?1 AND teacher_id = ?2 AND updated_at = ?3 AND deleted_at IS NULL';

/** شرط لـ tx.assert: الملف ?1 لسه مربوط بالحساب ?2 ونشط وقت الـ commit (كتابة المدرس لحاجة بتاعته — مهمة ٥ و٦). */
export const OWN_ACTIVE_TEACHER_SQL = 'SELECT 1 FROM teachers WHERE id = ?1 AND user_id = ?2 AND active = 1 AND deleted_at IS NULL';

/** subquery: ملفات المدرس المربوطة بالحساب `?` (نطاق own للمدرس في وحدات تانية). */
export const TEACHER_IDS_OF_USER_SQL = 'SELECT id FROM teachers WHERE user_id = ? AND active = 1 AND deleted_at IS NULL'; // M-06: ملف متعلق ← مفيش وصول فورًا

/**
 * لقطة كل فترات إتاحة المدرس ?1 (id@updated_at مرتبة بالـ id) — مراجعة ChatGPT M-02: تعديلين إتاحة متزامنين
 * (كل واحد لوحده آمن، الاتنين مع بعض يطلّعوا تجربة برّا) ← التاني بيترفض لأن اللقطة اتغيرت (?2 = اللقطة وقت الفحص).
 */
export const AVAILABILITY_SNAPSHOT_SQL = `SELECT 1 WHERE COALESCE((SELECT group_concat(id || '@' || COALESCE(updated_at, ''), ',')
  FROM (SELECT id, updated_at FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL ORDER BY id)), '') = ?2`;

/** نفس تعامل `updated_at` الفاضي في الطرفين (COALESCE في SQL و?? '' هنا) — D4، ٩ ديسمبر ٢٠٢٦. */
export const availabilitySnapshot = (rows: readonly { id: string; updated_at: string | null }[]) =>
  [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((r) => `${r.id}@${r.updated_at ?? ''}`).join(',');

export async function availabilityOf(db: D1Database, teacherId: string): Promise<AvailabilityRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, teacher_id, weekday, start_local, end_local, tz, span_id, updated_at FROM teacher_availability
       WHERE teacher_id = ?1 AND deleted_at IS NULL ORDER BY weekday, start_local, id`,
    )
    .bind(teacherId)
    .all<AvailabilityRow>();
  return results;
}

export async function ratesOf(db: D1Database, teacherId: string): Promise<RateRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, teacher_id, rate_per_hour, currency, effective_from, updated_at FROM teacher_rates
       WHERE teacher_id = ?1 AND deleted_at IS NULL ORDER BY effective_from DESC, id DESC`,
    )
    .bind(teacherId)
    .all<RateRow>();
  return results;
}

export interface LocalSide {
  date: string;
  weekday: number;
  start: string;
  end: string;
  end_date: string;
}

export interface Occurrence {
  /** الفترات اللي اتجمعت في الموعد ده (متداخلة أو لازقة في UTC). */
  slot_ids: string[];
  starts_at: string;
  ends_at: string;
  /** وقت المدرس (منطقة فتراته — منطقة واحدة لكل مدرس). */
  teacher: LocalSide & { tz: string };
  /** العرض دايمًا بتوقيت مصر + توقيت العميل جنب بعض (CLAUDE.md §٧ قاعدة ٥). */
  cairo: LocalSide;
  client: (LocalSide & { tz: string }) | null;
}

/** نهاية الفترة: '24:00' لو خلصت نص الليل بالظبط، و`end_date` لو عدّت ليوم تاني بتوقيت المنطقة دي. */
function side(s: LocalView, e: LocalView): LocalSide {
  const midnight = e.time === '00:00' && addDays(s.date, 1) === e.date;
  return { date: s.date, weekday: s.weekday, start: s.time, end: midnight ? '24:00' : e.time, end_date: midnight ? s.date : e.date };
}

/**
 * الإتاحة الأسبوعية ← مواعيد فعلية لكل تاريخ لوحده (CLAUDE.md §٧ قاعدة ٤). مفيش offset ثابت:
 * كل تاريخ بيتحول بالـ offset بتاعه، فالعرض للعميل بيتغير صح حوالين تغيير التوقيت في مصر أو أمريكا.
 * `from` + `days` = تواريخ بتوقيت فترات المدرس.
 * المواعيد المتداخلة أو اللازقة في UTC بتتجمع في موعد واحد (مراجعة ChatGPT ب): فجوة الصيفي ممكن تخلي فترتين
 * مختلفتين نفس اللحظة، وفترة نص الليل المتسجلة سطرين (لحد 24:00 + من 00:00) بتتعرض متصلة.
 */
export function expandAvailability(slots: readonly AvailabilityRow[], from: string, days: number, clientTz: string | null): Occurrence[] {
  const raw: { ids: string[]; start: number; end: number; tz: string }[] = [];
  for (const slot of slots) {
    for (let i = 0; i < days; i++) {
      const date = addDays(from, i);
      if (weekdayOf(date) !== slot.weekday) continue;
      const start = zonedToUtc(date, slot.start_local, slot.tz).getTime();
      const end = zonedToUtc(date, slot.end_local, slot.tz).getTime();
      if (end > start) raw.push({ ids: [slot.id], start, end, tz: slot.tz }); // فترة كلها جوه فجوة الصيفي ← مفيش
    }
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: typeof raw = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
      for (const id of r.ids) if (!last.ids.includes(id)) last.ids.push(id);
    } else merged.push({ ...r, ids: [...r.ids] });
  }
  return merged.map((m) => {
    const start = new Date(m.start);
    const end = new Date(m.end);
    const view = (tz: string) => side(utcToZoned(start, tz), utcToZoned(end, tz));
    return {
      slot_ids: m.ids,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      teacher: { tz: m.tz, ...view(m.tz) },
      cairo: view(CAIRO_TZ),
      client: clientTz ? { tz: clientTz, ...view(clientTz) } : null,
    };
  });
}

/** شرط tx.assert: حد الدقايق الأسبوعية للمدرس ?1 لسه ?2 وقت الـ commit (تنبيه/منع حد الساعات — مهمة ٧). */
export const TEACHER_MAX_UNCHANGED_SQL = 'SELECT 1 FROM teachers WHERE id = ?1 AND max_weekly_minutes = ?2 AND deleted_at IS NULL';
