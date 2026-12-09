// تقرير التقدم الشهري (مرحلة ٢ — CLAUDE.md §٦ progress_reports): المدرس بيكتب لطلابه بس، المتابعة بتراجع وتبعت.
// الإرسال لولي الأمر = حدث progressReport.sent ← المحادثات بتبعت الرسالة (نفس حارس الإرسال) وبتسجلها في message_log.
// تقرير كويس (rating ≥ الحد) أو ختم سورة ← referral.askSuggested (families بتسجل الطلب والمهام بتطلّع المهمة لو مسموح).
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError, type ApiErrorReason, type Authorization } from '../../contracts/api';
import { readConfig } from '../../config/read';
import { likeContains, normalizedText, searchNameKey, searchNameSql } from '../../shared/text';
import { parseLimit } from '../../shared/limit';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import { CANONICAL_FAMILY_SQL } from '../families/queries';
import { teacherIdByUser } from '../teachers/queries';
import { getProgressReport, reportNumbers, salesFamilyScope, type ProgressReportRow } from './queries';
import type { Ctx } from './booking';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';

const invalid = (field?: string, reason: ApiErrorReason = 'field_invalid_format'): never => {
  throw new ApiError('validation', REASON_TEXT[reason], reason, field);
};
const isTeacher = (a: Authorization) => a.principal.kind === 'user' && a.principal.role === 'teacher';
const userOf = (a: Authorization) => (a.principal.kind === 'user' ? a.principal.userId : a.principal.tokenId);
const FIELDS = ['subscription_id', 'month', 'memorized_from', 'memorized_to', 'level_key', 'rating', 'surah_completed', 'teacher_notes', 'support_points', 'next_month_plan'];

async function myTeacherId(ctx: Pick<Ctx, 'db' | 'auth'>): Promise<string | null> {
  if (ctx.auth.scope !== 'own') return null;
  const id = ctx.auth.principal.kind === 'user' ? await teacherIdByUser(ctx.db, ctx.auth.principal.userId) : null;
  if (!id) throw new ApiError('forbidden', REASON_TEXT.no_teacher_profile_linked, 'no_teacher_profile_linked');
  return id;
}

/** مؤشر الترقيم: آخر صف في الصفحة اللي فاتت (`month|submitted_at|id`). */
function reportCursor(raw: string | undefined): [string, string, string] | null {
  if (!raw) return null;
  const parts = raw.split('|');
  if (parts.length !== 3 || parts.some((p) => !p)) invalid('cursor');
  const [month, submittedAt, id] = parts as [string, string, string];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('cursor');
  return [month, submittedAt, id];
}

/** القائمة: المدرس تقاريره بس. فلتر الحالة على الحالتين (محتوى: draft/approved · إرسال: not_sent/sent/failed). */
export async function listReports(ctx: Omit<Ctx, 'tx'>, q: Record<string, string | undefined>) {
  const mine = await myTeacherId(ctx);
  const where = ['p.deleted_at IS NULL', 'p.superseded_by_id IS NULL'], params: unknown[] = []; // القايمة بتعرض النسخة الحية بس
  if (mine) (where.push('p.teacher_id = ?'), params.push(mine));
  const own = salesFamilyScope(ctx.auth, 'p');
  if (own) (where.push(own.sql), params.push(...own.params));
  if (q.status) {
    if (!['draft', 'approved', 'not_sent', 'sent', 'failed'].includes(q.status)) invalid('status');
    if (q.status === 'draft' || q.status === 'approved') { where.push('p.content_state = ?'); params.push(q.status); }
    else { where.push('p.send_state = ?'); params.push(q.status); }
  }
  if (q.month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) invalid('month');
    where.push('p.month = ?'); params.push(q.month);
  }
  if (q.subscription_id) (where.push('p.subscription_id = ?'), params.push(q.subscription_id));
  const term = (q.q ?? '').trim();
  if (term) {
    if (term.length > 60) invalid('q');
    const like = likeContains(searchNameKey(term));
    where.push(`(${searchNameSql('c.name')} LIKE ? ESCAPE '\\' OR ${searchNameSql('f.parent_name')} LIKE ? ESCAPE '\\' OR ${searchNameSql('t.name')} LIKE ? ESCAPE '\\')`);
    params.push(like, like, like);
  }
  const limit = parseLimit(q.limit, 50, 100), cursor = reportCursor(q.cursor);
  // الإجمالي بيتحسب على نفس الفلتر **بدون** الـcursor — استعلام عدّ واحد في نفس الجولة مع الصفحة
  // (نفس عقد قوايم الفواتير: count=1)، عشان الندّافة تكتب «١-٥٠ من ٢٣١» بدل «صفحة N».
  const countWhere = where.slice(), countParams = params.slice();
  if (cursor) {
    where.push('(p.month < ? OR (p.month = ? AND (p.submitted_at < ? OR (p.submitted_at = ? AND p.id < ?))))');
    params.push(cursor[0], cursor[0], cursor[1], cursor[1], cursor[2]);
  }
  const [{ results }, counted] = await Promise.all([
    ctx.db.prepare(
      `SELECT p.id, p.subscription_id, p.family_id, f.parent_name AS family_name, p.child_id, c.name AS child_name, p.teacher_id, t.name AS teacher_name, p.month, p.memorized_from, p.memorized_to,
       p.level_key, p.rating, p.surah_completed, p.teacher_notes, p.support_points, p.next_month_plan, p.content_state, p.send_state,
       p.approved_by, p.approved_at, p.send_error, p.version, p.submitted_at, p.reviewed_by, p.reviewed_at, p.sent_to_parent_at, p.sent_by, p.updated_at
     FROM progress_reports p JOIN children c ON c.id = p.child_id JOIN teachers t ON t.id = p.teacher_id
       LEFT JOIN families f ON f.id = p.family_id AND f.deleted_at IS NULL
     WHERE ${where.join(' AND ')} ORDER BY p.month DESC, p.submitted_at DESC, p.id DESC LIMIT ${limit + 1}`,
    ).bind(...params).all<{ month: string; submitted_at: string; id: string }>(),
    ctx.db.prepare(
      `SELECT COUNT(*) AS n FROM progress_reports p JOIN children c ON c.id = p.child_id JOIN teachers t ON t.id = p.teacher_id
         LEFT JOIN families f ON f.id = p.family_id AND f.deleted_at IS NULL
       WHERE ${countWhere.join(' AND ')}`,
    ).bind(...countParams).first<{ n: number }>(),
  ]);
  const items = results.slice(0, limit), last = items[items.length - 1];
  const total = counted?.n;
  return { items, next_cursor: results.length > limit && last ? `${last.month}|${last.submitted_at}|${last.id}` : null, ...(Number.isSafeInteger(total) && (total as number) >= 0 ? { total } : {}) };
}

/** الاشتراكات اللي محتاجة تقرير الشهر ده (للمدرس: طلابه النشطين). */
export async function pendingReports(ctx: Omit<Ctx, 'tx'>) {
  const mine = await myTeacherId(ctx);
  const month = cairoToday(ctx.now).slice(0, 7), own = salesFamilyScope(ctx.auth, 's', mine ? 3 : 2);
  const { results } = await ctx.db.prepare(
    `SELECT s.id AS subscription_id, s.child_id, c.name AS child_name, s.teacher_id, t.name AS teacher_name,
            k.key AS package_key, k.lesson_minutes AS lesson_minutes, k.lessons_per_week AS lessons_per_week, s.start_date AS start_date
     FROM subscriptions s JOIN children c ON c.id = s.child_id AND c.deleted_at IS NULL JOIN teachers t ON t.id = s.teacher_id
     LEFT JOIN packages k ON k.id = s.package_id
     WHERE s.status = 'active' AND s.deleted_at IS NULL ${mine ? 'AND s.teacher_id = ?2' : ''} ${own ? 'AND ' + own.sql : ''}
       AND NOT EXISTS (SELECT 1 FROM progress_reports p WHERE p.subscription_id = s.id AND p.month = ?1 AND p.deleted_at IS NULL)
     ORDER BY t.name, c.name LIMIT 300`,
  ).bind(month, ...(mine ? [mine] : []), ...(own ? own.params : [])).all();
  return { month, items: results };
}

/** ملخص الشهر (٩ ديسمبر ٢٠٢٦): تغطية التقارير + توزيع التقييمات + الحضور من الsnapshot + قايمة الناقص.
 *  قراءة بس — مفيش إرسال ومفيش طباعة، والإرسال لولي الأمر مساره sendReport.
 *  القاعدة اللي أحمد بيفرضها: الأرقام بتقفل — مجموع التوزيع = عدد المعتمد = مقام المتوسط. */
export async function monthlyProgress(ctx: Omit<Ctx, 'tx'>, q: Record<string, string | undefined>) {
  const mine = await myTeacherId(ctx);
  const today = cairoToday(ctx.now);
  const month = (q.month ?? '').trim() || today.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('month');
  const fillDay = await readConfig(ctx.db, 'academic.progress_report_fill_day');
  const due = `${month}-${String(fillDay).padStart(2, '0')}`;
  const own = salesFamilyScope(ctx.auth, 's', mine ? 3 : 2);
  const scope = `${mine ? ' AND s.teacher_id = ?2' : ''}${own ? ' AND ' + own.sql : ''}`;
  const params = [month, ...(mine ? [mine] : []), ...(own ? own.params : [])];
  // مقام واحد لكل الأرقام: اشتراك نشط والشهر جوه مدته. من غيره التوزيع والمتوسط بيقعدوا على مقام
  // مختلف عن التغطية، والأرقام ما تقفلش (اللي أحمد رفضه في الموك أب).
  const inMonth = `s.status = 'active' AND s.deleted_at IS NULL AND substr(s.start_date, 1, 7) <= ?1
    AND (s.end_date IS NULL OR substr(s.end_date, 1, 7) >= ?1)${scope}`;
  const live = 'p.month = ?1 AND p.deleted_at IS NULL AND p.superseded_by_id IS NULL';

  const required = (await ctx.db.prepare(`SELECT COUNT(*) AS n FROM subscriptions s WHERE ${inMonth}`)
    .bind(...params).first<{ n: number }>())?.n ?? 0;

  const agg = await ctx.db.prepare(
    `SELECT COUNT(*) AS written,
       SUM(CASE WHEN p.content_state = 'approved' THEN 1 ELSE 0 END) AS approved,
       SUM(CASE WHEN p.content_state = 'draft' THEN 1 ELSE 0 END) AS draft,
       SUM(CASE WHEN p.content_state = 'approved' AND p.surah_completed = 1 THEN 1 ELSE 0 END) AS surah_completed,
       SUM(COALESCE(json_extract(p.attendance_json, '$.held'), 0)) AS held,
       SUM(COALESCE(json_extract(p.attendance_json, '$.student_absent'), 0)) AS student_absent,
       SUM(COALESCE(json_extract(p.attendance_json, '$.teacher_absent'), 0)) AS teacher_absent,
       SUM(COALESCE(json_extract(p.attendance_json, '$.cancelled'), 0)) AS cancelled,
       SUM(COALESCE(json_extract(p.attendance_json, '$.rescheduled'), 0)) AS rescheduled,
       SUM(COALESCE(json_extract(p.attendance_json, '$.minutes'), 0)) AS minutes
     FROM progress_reports p JOIN subscriptions s ON s.id = p.subscription_id AND s.deleted_at IS NULL
     WHERE ${inMonth} AND ${live}`,
  ).bind(...params).first<Record<string, number | null>>();
  const n = (k: string) => agg?.[k] ?? 0;

  const dist = await ctx.db.prepare(
    `SELECT p.rating AS rating, COUNT(*) AS n
     FROM progress_reports p JOIN subscriptions s ON s.id = p.subscription_id AND s.deleted_at IS NULL
     WHERE ${inMonth} AND ${live} AND p.content_state = 'approved'
     GROUP BY p.rating`,
  ).bind(...params).all<{ rating: number; n: number }>();
  const byRating = new Map((dist.results ?? []).map((r) => [r.rating, r.n]));
  const distribution = [5, 4, 3, 2, 1].map((rating) => ({ rating, count: byRating.get(rating) ?? 0 }));
  const total = distribution.reduce((sum, d) => sum + d.count, 0);
  // الشهر من غير معتمد: المتوسط null مش صفر. صفر معناه «اتقيّم وطلع صفر»، وده مش اللي حصل.
  const average = total === 0 ? null : Math.round((distribution.reduce((sum, d) => sum + d.rating * d.count, 0) / total) * 10) / 10;

  const missingRows = await ctx.db.prepare(
    `SELECT s.id AS subscription_id, s.child_id, c.name AS child_name, f.parent_name AS family_name,
            s.teacher_id, t.name AS teacher_name, p.content_state AS content_state,
            k.key AS package_key, k.lesson_minutes AS lesson_minutes, k.lessons_per_week AS lessons_per_week,
            s.start_date AS start_date
     FROM subscriptions s
     JOIN children c ON c.id = s.child_id AND c.deleted_at IS NULL
     JOIN teachers t ON t.id = s.teacher_id
     LEFT JOIN packages k ON k.id = s.package_id
     LEFT JOIN families f ON f.id = s.family_id AND f.deleted_at IS NULL
     LEFT JOIN progress_reports p ON p.subscription_id = s.id AND ${live}
     WHERE ${inMonth} AND (p.id IS NULL OR p.content_state = 'draft')
     ORDER BY (p.id IS NOT NULL), t.name, c.name LIMIT 300`,
  ).bind(...params).all<{ subscription_id: string; child_id: string; child_name: string | null; family_name: string | null; teacher_id: string; teacher_name: string | null; content_state: string | null; package_key: string | null; lesson_minutes: number | null; lessons_per_week: number | null; start_date: string | null }>();
  const lag = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`);
  const daysLate = Number.isFinite(lag) ? Math.max(0, Math.round(lag / 86400000)) : 0;
  const items = (missingRows.results ?? []).map((r) => ({
    subscription_id: r.subscription_id,
    child_id: r.child_id,
    child_name: r.child_name,
    family_name: r.family_name,
    teacher_id: r.teacher_id,
    teacher_name: r.teacher_name,
    // الصف مفتاحه الاشتراك مش الطفل: طفل باشتراكين في نفس الشهر بيطلع صفين، والعمودين دول هما اللي بيفرّقوهم.
    package_key: r.package_key,
    // المدة وعدد الحصص هما شكل الباقة اللي الشاشة بتكتبه بالعربي — المفتاح (`m30_w2`) كود ومش بيتعرض.
    lesson_minutes: r.lesson_minutes,
    lessons_per_week: r.lessons_per_week,
    start_date: r.start_date,
    state: r.content_state === 'draft' ? ('draft' as const) : ('missing' as const),
    // المسودة مستنية اعتماد المشرف الأكاديمي، والناقص خالص مسؤوليته المدرس.
    owner: r.content_state === 'draft' ? ('supervisor' as const) : ('teacher' as const),
    days_late: daysLate,
  }));

  return {
    month,
    today,
    future: month > today.slice(0, 7),
    due_date: due,
    fill_day: fillDay,
    coverage: {
      required,
      written: n('written'),
      approved: n('approved'),
      draft: n('draft'),
      missing: Math.max(0, required - n('written')),
    },
    rating: { distribution, total, average, surah_completed: n('surah_completed') },
    attendance: {
      held: n('held'),
      student_absent: n('student_absent'),
      teacher_absent: n('teacher_absent'),
      cancelled: n('cancelled'),
      rescheduled: n('rescheduled'),
      minutes: n('minutes'),
      from_reports: n('written'),
    },
    missing: { count: items.length, items },
    empty: n('approved') === 0,
  };
}

function reportInput(input: Record<string, unknown>) {
  if (Object.keys(input).some((k) => !FIELDS.includes(k) && k !== 'expected_updated_at')) invalid(undefined, 'query_invalid');
  if (typeof input.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) invalid('month');
  if (!Number.isInteger(input.rating) || (input.rating as number) < 1 || (input.rating as number) > 5) invalid('rating');
  if (input.surah_completed !== undefined && typeof input.surah_completed !== 'boolean') invalid('surah_completed');
  return {
    month: input.month as string,
    memorized_from: normalizedText(input.memorized_from, 'memorized_from', 80),
    memorized_to: normalizedText(input.memorized_to, 'memorized_to', 80),
    level_key: input.level_key === undefined || input.level_key === null || input.level_key === '' ? null
      : typeof input.level_key === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(input.level_key) ? input.level_key : invalid('level_key'),
    rating: input.rating as number,
    surah_completed: input.surah_completed ? 1 : 0,
    teacher_notes: normalizedText(input.teacher_notes, 'teacher_notes', 1000, false, 'multiline'),
    support_points: normalizedText(input.support_points, 'support_points', 1000, false, 'multiline'),
    next_month_plan: normalizedText(input.next_month_plan, 'next_month_plan', 1000, false, 'multiline'),
  };
}

/** نص إجباري: مش فاضي ومش '[REDACTED]' (تقرير أسرته اتخفّت هويتها مش هيتعتمد). */
const filled = (v: string | null | undefined) => typeof v === 'string' && v.trim().length > 0 && v.trim() !== '[REDACTED]';

/** كتابة التقرير (مسودة). التقرير المعتمد مش بيتعدّل — التصحيح نسخة جديدة موثّقة (correctReport).
 *  الأرقام (حضور الحصص) بيتسحبها النظام هنا وقت كل حفظ، مش بتيجي من العميل. */
export async function submitReport(ctx: Ctx, input: Record<string, unknown>) {
  const mine = await myTeacherId(ctx);
  if (typeof input.subscription_id !== 'string') invalid('subscription_id');
  const sub = await ctx.db.prepare('SELECT id, family_id, child_id, teacher_id, status, start_date FROM subscriptions WHERE id = ?1 AND deleted_at IS NULL').bind(input.subscription_id)
    .first<{ id: string; family_id: string; child_id: string; teacher_id: string; status: string; start_date: string }>();
  if (!sub || (mine && sub.teacher_id !== mine)) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const v = reportInput(input);
  const thisMonth = cairoToday(ctx.now).slice(0, 7);
  if (v.month > thisMonth) invalid('month');
  if (v.month < sub.start_date.slice(0, 7)) invalid('month');
  const old = await ctx.db.prepare('SELECT * FROM progress_reports WHERE subscription_id = ?1 AND month = ?2 AND deleted_at IS NULL AND superseded_by_id IS NULL').bind(sub.id, v.month).first<ProgressReportRow>();
  const at = ctx.now.toISOString();
  const numbers = await reportNumbers(ctx.db, sub.id, v.month);
  const attendance = JSON.stringify(numbers.attendance), metrics = JSON.stringify(numbers.metrics);
  ctx.tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [sub.family_id]);
  let id: string;
  if (old) {
    if (old.send_state === 'sent') throw new ApiError('conflict', REASON_TEXT.report_already_sent, 'report_already_sent');
    if (old.content_state === 'approved') throw new ApiError('conflict', REASON_TEXT.report_approved_immutable, 'report_approved_immutable');
    requireExpectedUpdatedAt(input.expected_updated_at);
    ctx.tx.expect('progress_reports', old.id, input.expected_updated_at as string);
    ctx.tx.run(
      `UPDATE progress_reports SET memorized_from = ?2, memorized_to = ?3, level_key = ?4, rating = ?5, surah_completed = ?6, teacher_notes = ?7,
         support_points = ?8, next_month_plan = ?9, attendance_json = ?10, metrics_json = ?11,
         reviewed_by = NULL, reviewed_at = NULL, submitted_at = ?12, updated_at = ?12
       WHERE id = ?1 AND send_state <> 'sent' AND content_state = 'draft'`,
      [old.id, v.memorized_from, v.memorized_to, v.level_key, v.rating, v.surah_completed, v.teacher_notes, v.support_points, v.next_month_plan, attendance, metrics, at],
      { entity: 'progress_reports', entityId: old.id, action: 'update', before: { rating: old.rating, surah_completed: old.surah_completed, content_state: old.content_state }, after: { rating: v.rating, surah_completed: v.surah_completed } },
    );
    id = old.id;
  } else {
    id = ulid();
    ctx.tx.run(
      `INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, memorized_from, memorized_to, level_key, rating, surah_completed, teacher_notes,
         support_points, next_month_plan, attendance_json, metrics_json,
         content_state, send_state, submitted_at, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'draft', 'not_sent', ?17, ?17, ?18, ?17)`,
      [id, sub.id, sub.family_id, sub.child_id, sub.teacher_id, v.month, v.memorized_from, v.memorized_to, v.level_key, v.rating, v.surah_completed, v.teacher_notes, v.support_points, v.next_month_plan, attendance, metrics, at, ctx.tx.actor],
      { entity: 'progress_reports', entityId: id, action: 'create', after: { subscription_id: sub.id, month: v.month, rating: v.rating, surah_completed: v.surah_completed } },
    );
  }
  ctx.tx.emit('progressReport.submitted', { reportId: id, subscriptionId: sub.id });
  await ctx.tx.commit();
  return { id, content_state: 'draft' as const, send_state: 'not_sent' as const };
}

/** تفاصيل تقرير واحد لصفحة الكتابة: التقرير + أرقام الحصص + أسماء العرض (نفس مصدر القايمة). */
export async function reportDetail(ctx: Omit<Ctx, 'tx'>, id: string) {
  const r = await getProgressReport(ctx.db, id);
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const mine = await myTeacherId(ctx);
  if (mine && r.teacher_id !== mine) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const own = salesFamilyScope(ctx.auth, 'x');
  if (own) {
    const ok = await ctx.db.prepare(`SELECT 1 FROM families x WHERE x.id = ?1 AND x.assignee_id = ?2 AND x.deleted_at IS NULL`).bind(r.family_id, own.params[0]).first();
    if (!ok) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  }
  const names = await ctx.db.prepare(
    `SELECT c.name AS child_name, f.parent_name AS family_name, t.name AS teacher_name FROM progress_reports p
     JOIN children c ON c.id = p.child_id JOIN teachers t ON t.id = p.teacher_id LEFT JOIN families f ON f.id = p.family_id WHERE p.id = ?1`,
  ).bind(id).first<{ child_name: string | null; family_name: string | null; teacher_name: string | null }>();
  const numbers = await reportNumbers(ctx.db, r.subscription_id, r.month);
  return { report: r, numbers, ...names };
}

/** سياق محرر التقرير الجديد (عيب R-27/R-69/R-80، ٩ ديسمبر ٢٠٢٦): الصفحة بتتفتح من القايمة بـ`?sub=..&month=..`
 *  وكانت بترسم محرر كامل بأسماء «غير محدد» — مفيش حاجة كانت بتقرا الاشتراك أصلًا.
 *  هنا الأسماء والأرقام بتييجوا من الاشتراك نفسه (نفس استعلامات القايمة والتفاصيل)، والمسودة الحية للشهر ده
 *  بترجع في نفس الرد عشان تتفتح للتعديل بدل ما محرر فاضي يكتب فوقها.
 *  الشهر الافتراضي = شهر القاهرة الحالي (نفس قاعدة pendingReports)، فالفتح من صفحة الاشتراك مش محتاج بارامتر. */
export async function reportContext(ctx: Omit<Ctx, 'tx'>, subscriptionId: string, q: Record<string, string | undefined>) {
  const mine = await myTeacherId(ctx);
  const sub = await ctx.db.prepare('SELECT id, family_id, child_id, teacher_id, status, start_date FROM subscriptions WHERE id = ?1 AND deleted_at IS NULL').bind(subscriptionId)
    .first<{ id: string; family_id: string; child_id: string; teacher_id: string; status: string; start_date: string }>();
  if (!sub || (mine && sub.teacher_id !== mine)) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const own = salesFamilyScope(ctx.auth, 'x');
  if (own) {
    const ok = await ctx.db.prepare(`SELECT 1 FROM families x WHERE x.id = ?1 AND x.assignee_id = ?2 AND x.deleted_at IS NULL`).bind(sub.family_id, own.params[0]).first();
    if (!ok) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  }
  const month = (q.month ?? '').trim() || cairoToday(ctx.now).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) invalid('month');
  const names = await ctx.db.prepare(
    `SELECT c.name AS child_name, f.parent_name AS family_name, t.name AS teacher_name FROM subscriptions s
     JOIN children c ON c.id = s.child_id JOIN teachers t ON t.id = s.teacher_id
     LEFT JOIN families f ON f.id = s.family_id AND f.deleted_at IS NULL WHERE s.id = ?1`,
  ).bind(sub.id).first<{ child_name: string | null; family_name: string | null; teacher_name: string | null }>();
  const report = await ctx.db.prepare(
    'SELECT * FROM progress_reports WHERE subscription_id = ?1 AND month = ?2 AND deleted_at IS NULL AND superseded_by_id IS NULL',
  ).bind(sub.id, month).first<ProgressReportRow>();
  return {
    subscription_id: sub.id, month, status: sub.status, start_date: sub.start_date,
    child_name: names?.child_name ?? null, family_name: names?.family_name ?? null, teacher_name: names?.teacher_name ?? null,
    numbers: await reportNumbers(ctx.db, sub.id, month),
    report: report ?? null,
  };
}

async function reviewable(ctx: Ctx, id: string, input: Record<string, unknown>) {
  if (isTeacher(ctx.auth)) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const r = await getProgressReport(ctx.db, id);
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const own = salesFamilyScope(ctx.auth, 'x');
  if (own) {
    const ownerSql = `SELECT 1 FROM families x WHERE x.id = ?1 AND x.assignee_id = ?2 AND x.deleted_at IS NULL`;
    if (!(await ctx.db.prepare(ownerSql).bind(r.family_id, own.params[0]).first())) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
    ctx.tx.assert(ownerSql, [r.family_id, own.params[0]]); // still true at commit
  }
  requireExpectedUpdatedAt(input.expected_updated_at);
  return r;
}

/** الاعتماد = المشرف الأكاديمي. الإعلان بقى صلاحية صريحة `progressReports.approve` (مالك/أدمن بس، قرار ٩ ديسمبر ٢٠٢٦)،
 *  وفحص الدور تحت سايب كخط تاني: أي منح مستقبلي من شاشة الصلاحيات مايعدّيش الاعتماد لدور تاني.
 *  ممنوع يعتمد تقرير كتبه هو، وممنوع الاعتماد قبل ما «نقاط تحتاج دعم» و«خطة الشهر الجاي» يتكتبوا. */
export async function approveReport(ctx: Ctx, id: string, input: Record<string, unknown>) {
  const r = await reviewable(ctx, id, input);
  const me = userOf(ctx.auth);
  // المشرف الأكاديمي = مالك أو أدمن (قرار الأب 06/12/2026). من ٩ ديسمبر الراوت نفسه معلن progressReports.approve
  // (مالك/أدمن)، فالفحص ده بقى حزام تاني مش الحارس الوحيد — والإرسال لسه على progressReports.review للسيلز والمنسق.
  const role = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.role : null;
  if (role !== 'owner' && role !== 'admin') throw new ApiError('forbidden', REASON_TEXT.report_approver_role, 'report_approver_role');
  if (r.send_state === 'sent') throw new ApiError('conflict', REASON_TEXT.report_already_sent, 'report_already_sent');
  if (r.content_state === 'approved') throw new ApiError('conflict', REASON_TEXT.report_already_approved, 'report_already_approved');
  // created_by بيتخزن بصيغة 'user:<id>' — بنقارن بالصيغتين عشان مفيش اعتماد ذاتي بأي شكل.
  if (r.created_by === me || r.created_by === 'user:' + me) throw new ApiError('forbidden', REASON_TEXT.report_self_approval, 'report_self_approval');
  if (!filled(r.support_points) || !filled(r.next_month_plan)) throw new ApiError('conflict', REASON_TEXT.report_missing_required, 'report_missing_required');
  const at = ctx.now.toISOString();
  ctx.tx.expect('progress_reports', r.id, input.expected_updated_at as string);
  ctx.tx.run(`UPDATE progress_reports SET content_state = 'approved', approved_by = ?2, approved_at = ?3, reviewed_by = ?2, reviewed_at = ?3, updated_at = ?3
     WHERE id = ?1 AND send_state <> 'sent' AND content_state = 'draft'`,
    [r.id, me, at], { entity: 'progress_reports', entityId: r.id, action: 'approve', before: { content_state: r.content_state }, after: { content_state: 'approved' } });
  // الاعتماد هو اللحظة اللي مهمة «ابعت التقرير» بتتفتح فيها (المهمة بتتفتح للمعتمد بس).
  ctx.tx.emit('progressReport.submitted', { reportId: r.id, subscriptionId: r.subscription_id });
  await ctx.tx.commit();
  return { id: r.id, content_state: 'approved' as const };
}

/** تصحيح تقرير معتمد = نسخة جديدة موثّقة بسبب، والقديمة بتتقفل ومبتتعدلش (قرار 06/12/2026). */
export async function correctReport(ctx: Ctx, id: string, input: Record<string, unknown>) {
  const mine = await myTeacherId(ctx);
  const r = await getProgressReport(ctx.db, id);
  if (!r || (mine && r.teacher_id !== mine)) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (r.superseded_by_id) throw new ApiError('conflict', REASON_TEXT.report_superseded, 'report_superseded');
  if (r.content_state !== 'approved') throw new ApiError('conflict', REASON_TEXT.report_not_approved, 'report_not_approved');
  const reason = normalizedText(input.correction_reason, 'correction_reason', 500, true, 'multiline');
  const at = ctx.now.toISOString(), newId = ulid(), version = r.version + 1;
  ctx.tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [r.family_id]);
  // ⚠ شرط مش اختياري (قرار الأب 06/12/2026): القفل والإضافة في نفس الترنزاكشن، وبالترتيب ده —
  // الفهرس الحيّ ux_progress_reports_live بيسمح بصف واحد لكل (اشتراك، شهر)، فقفل القديمة الأول هو اللي بيسمح
  // بإضافة الجديدة. أي تعديل بعد كده لازم يحافظ على الشرطين دول مع بعض.
  ctx.tx.run(`UPDATE progress_reports SET superseded_by_id = ?2, updated_at = ?3 WHERE id = ?1`,
    [r.id, newId, at], { entity: 'progress_reports', entityId: r.id, action: 'supersede', after: { superseded_by_id: newId } });
  ctx.tx.run(
    `INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, memorized_from, memorized_to, level_key, rating, surah_completed, teacher_notes,
       support_points, next_month_plan, attendance_json, metrics_json, content_state, send_state, version, supersedes_id, correction_reason,
       submitted_at, created_at, created_by, updated_at)
     SELECT ?1, subscription_id, family_id, child_id, teacher_id, month, memorized_from, memorized_to, level_key, rating, surah_completed, teacher_notes,
       support_points, next_month_plan, attendance_json, metrics_json, 'draft', 'not_sent', ?2, id, ?3, ?4, ?4, ?5, ?4
     FROM progress_reports WHERE id = ?6 AND deleted_at IS NULL`,
    [newId, version, reason, at, ctx.tx.actor, r.id],
    { entity: 'progress_reports', entityId: newId, action: 'create', after: { supersedes_id: r.id, version } },
  );
  await ctx.tx.commit();
  return { id: newId, version, content_state: 'draft' as const };
}

/** الإرسال لولي الأمر: لازم يكون معتمد الأول. الحالة `sent` بتتسجل لما قناة الإرسال تقبل الرسالة
 *  (onProgressReportDelivery في handlers.ts)، مش بمجرد الطلب — والليبل في الشاشة «اتبعت» مش «اتسلّم». */
export async function sendReport(ctx: Ctx, id: string, input: Record<string, unknown>) {
  const r = await reviewable(ctx, id, input);
  if (r.send_state === 'sent') throw new ApiError('conflict', REASON_TEXT.report_already_sent, 'report_already_sent');
  if (r.content_state !== 'approved') throw new ApiError('conflict', REASON_TEXT.report_not_approved, 'report_not_approved');
  const at = ctx.now.toISOString();
  ctx.tx.expect('progress_reports', r.id, input.expected_updated_at as string);
  ctx.tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [r.family_id]);
  ctx.tx.run(
    `UPDATE progress_reports SET send_error = NULL, reviewed_by = COALESCE(reviewed_by, ?2), reviewed_at = COALESCE(reviewed_at, ?3), updated_at = ?3
     WHERE id = ?1 AND send_state <> 'sent'`,
    [r.id, userOf(ctx.auth), at], { entity: 'progress_reports', entityId: r.id, action: 'send_requested', before: { send_state: r.send_state }, after: { send_state: r.send_state } },
  );
  ctx.tx.emit('progressReport.sent', { reportId: r.id, familyId: r.family_id });
  const good = await readConfig(ctx.db, 'academic.progress_report_good_rating');
  if (r.surah_completed || r.rating >= good) {
    ctx.tx.emit('referral.askSuggested', { familyId: r.family_id, reportId: r.id, trigger: r.surah_completed ? 'surah_completed' : 'good_progress' });
  }
  await ctx.tx.commit();
  return { id: r.id, send_state: 'not_sent' as const };
}
