// كشف المدرس الشهري — 239أ (٩ ديسمبر ٢٠٢٦): أرقام المدرس في شهر واحد، قراءة بس.
// القاعدة نفسها اللي على ملخص الشهر: **الأرقام بتقفل** — حالات الحصص بتجمع على عدد الحصص،
// والمعتمد + المسودة بيجمعوا على عدد التقارير المكتوبة، والمتوسط على المعتمد بس، ومن غير معتمد = null مش صفر.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError, type ApiErrorReason } from '../../contracts/api';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './booking';

const invalid = (field: string, reason: ApiErrorReason = 'field_invalid_format'): never => {
  throw new ApiError('validation', REASON_TEXT[reason], reason, field);
};

export interface TeacherMonthRow {
  teacher_id: string;
  teacher_name: string | null;
  students: number;
  lessons_total: number;
  scheduled: number;
  held: number;
  student_absent: number;
  teacher_absent: number;
  cancelled: number;
  rescheduled: number;
  minutes: number;
  written: number;
  approved: number;
  draft: number;
  rating_average: number | null;
}

export async function teacherMonthly(ctx: Omit<Ctx, 'tx'>, q: Record<string, string | undefined>) {
  const today = cairoToday(ctx.now);
  const month = (q.month ?? '').trim() || today.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('month');

  // الحصص: الحالة والتاريخ من نفس الصف اللي تقرير الطفل بيقرا منه (local_date وإلا starts_at).
  // الست حالات كلها متعددة (scheduled كمان): من غيرها مجموع الحالات ما بيقفلش على عدد الحصص،
  // والحصص المولّدة من الجدول (scheduled) كانت بتقع من العدّ.
  const lessons = await ctx.db.prepare(
    `SELECT t.id AS teacher_id, t.name AS teacher_name,
            COUNT(DISTINCT s.child_id) AS students,
            COUNT(l.id) AS lessons_total,
            SUM(CASE WHEN l.status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled,
            SUM(CASE WHEN l.status = 'held' THEN 1 ELSE 0 END) AS held,
            SUM(CASE WHEN l.status = 'student_absent' THEN 1 ELSE 0 END) AS student_absent,
            SUM(CASE WHEN l.status = 'teacher_absent' THEN 1 ELSE 0 END) AS teacher_absent,
            SUM(CASE WHEN l.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
            SUM(CASE WHEN l.status = 'rescheduled' THEN 1 ELSE 0 END) AS rescheduled,
            SUM(CASE WHEN l.status = 'held' THEN l.duration_min ELSE 0 END) AS minutes
     FROM teachers t
     JOIN subscriptions s ON s.teacher_id = t.id AND s.deleted_at IS NULL AND s.status = 'active'
     LEFT JOIN lessons l ON l.subscription_id = s.id AND l.deleted_at IS NULL
       AND substr(COALESCE(l.local_date, substr(l.starts_at, 1, 10)), 1, 7) = ?1
     WHERE t.deleted_at IS NULL
     GROUP BY t.id, t.name
     ORDER BY t.name`,
  ).bind(month).all<Record<string, number | string | null>>();

  // التقارير: الحيّ بس (النسخة المقفولة بالتصحيح ما بتتعدش)، والمعتمد هو مقام المتوسط.
  const reports = await ctx.db.prepare(
    `SELECT p.teacher_id AS teacher_id,
            COUNT(*) AS written,
            SUM(CASE WHEN p.content_state = 'approved' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN p.content_state = 'draft' THEN 1 ELSE 0 END) AS draft,
            AVG(CASE WHEN p.content_state = 'approved' THEN p.rating END) AS rating_average
     FROM progress_reports p
     WHERE p.month = ?1 AND p.deleted_at IS NULL AND p.superseded_by_id IS NULL
     GROUP BY p.teacher_id`,
  ).bind(month).all<{ teacher_id: string; written: number; approved: number; draft: number; rating_average: number | null }>();
  const byTeacher = new Map((reports.results ?? []).map((r) => [r.teacher_id, r]));

  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const teachers: TeacherMonthRow[] = (lessons.results ?? []).map((r) => {
    const id = String(r.teacher_id), rep = byTeacher.get(id);
    const approved = n(rep?.approved), written = n(rep?.written);
    return {
      teacher_id: id,
      teacher_name: (r.teacher_name as string | null) ?? null,
      students: n(r.students),
      lessons_total: n(r.lessons_total),
      scheduled: n(r.scheduled),
      held: n(r.held),
      student_absent: n(r.student_absent),
      teacher_absent: n(r.teacher_absent),
      cancelled: n(r.cancelled),
      rescheduled: n(r.rescheduled),
      minutes: n(r.minutes),
      written,
      approved,
      draft: n(rep?.draft),
      // من غير تقرير معتمد: مفيش متوسط. صفر معناه «اتقيّم وطلع صفر»، وده مش اللي حصل.
      rating_average: approved === 0 || rep?.rating_average == null ? null : Math.round(rep.rating_average * 10) / 10,
    };
  });

  const sum = (pick: (t: TeacherMonthRow) => number) => teachers.reduce((s, t) => s + pick(t), 0);
  return {
    month,
    today,
    future: month > today.slice(0, 7),
    teachers,
    totals: {
      teachers: teachers.length,
      students: sum((t) => t.students),
      lessons_total: sum((t) => t.lessons_total),
      scheduled: sum((t) => t.scheduled),
      held: sum((t) => t.held),
      student_absent: sum((t) => t.student_absent),
      teacher_absent: sum((t) => t.teacher_absent),
      cancelled: sum((t) => t.cancelled),
      rescheduled: sum((t) => t.rescheduled),
      minutes: sum((t) => t.minutes),
      written: sum((t) => t.written),
      approved: sum((t) => t.approved),
      draft: sum((t) => t.draft),
    },
  };
}
