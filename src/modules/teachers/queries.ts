// استعلامات قراءة بس من جداول teachers — الوحدات التانية (trials، subscriptions، reports) بتستخدمها بدل ما تقرا الجداول.
import { ApiError, type Authorization } from '../../contracts/api';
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
  updated_at: string;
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
  if (!row) throw new ApiError('not_found', 'teacher not found');
  return row;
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

export async function availabilityOf(db: D1Database, teacherId: string): Promise<AvailabilityRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, teacher_id, weekday, start_local, end_local, tz, updated_at FROM teacher_availability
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
  slot_id: string;
  starts_at: string;
  ends_at: string;
  /** وقت المدرس زي ما اتسجل (منطقة الفترة). */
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
 * `from` + `days` = تواريخ بتوقيت الفترة نفسها (منطقة المدرس).
 */
export function expandAvailability(slots: readonly AvailabilityRow[], from: string, days: number, clientTz: string | null): Occurrence[] {
  const out: Occurrence[] = [];
  for (const slot of slots) {
    for (let i = 0; i < days; i++) {
      const date = addDays(from, i);
      if (weekdayOf(date) !== slot.weekday) continue;
      const start = zonedToUtc(date, slot.start_local, slot.tz);
      const end = zonedToUtc(date, slot.end_local, slot.tz);
      if (end.getTime() <= start.getTime()) continue; // فترة كلها جوه فجوة الصيفي (نادر جدًا)
      const view = (tz: string) => side(utcToZoned(start, tz), utcToZoned(end, tz));
      out.push({
        slot_id: slot.id,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        teacher: { tz: slot.tz, ...view(slot.tz) },
        cairo: view(CAIRO_TZ),
        client: clientTz ? { tz: clientTz, ...view(clientTz) } : null,
      });
    }
  }
  return out.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.slot_id.localeCompare(b.slot_id));
}
