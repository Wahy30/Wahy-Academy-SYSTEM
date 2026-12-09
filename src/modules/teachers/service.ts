import { MAX_NAME_UNITS } from '../../shared/text';
import { nameSearchClause } from '../../shared/search';
// منطق وحدة teachers — الكاتب الوحيد لـ teachers و teacher_availability و teacher_rates.
// قاعدة الـ race: أي UPDATE بيعتمد على قيمة اتقرت قبله ← `WHERE updated_at = ?` + tx.expect (conflict ويترفض الـ batch كله).
// شروط على جداول وحدات تانية (المستخدم لسه مدرس نشط) ← tx.assert جوه نفس الـ batch.
// مفيش log لأي بيانات شخصية. الأحداث: teacher.suspended (تعليق الطوارئ — مراجعة PR #8 M-06).
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { CURRENCIES } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { strayQueryParam } from '../../shared/query-params';
import { addDays, canonicalZone, isIanaZone, isIsoDate, isLocalTime, localDate } from '../../shared/time';
import { bookedSnapshot, upcomingBookedTrials, UPCOMING_BOOKED_SNAPSHOT_SQL } from '../trials/queries';
import { heldMinutesForTeacher, lessonsSnapshot, reservingRecurring, TEACHER_RESERVING_SNAPSHOT_SQL, upcomingLessons, UPCOMING_LESSONS_SNAPSHOT_SQL } from '../subscriptions/queries';
import { fromRange, occurrencesIn, offsetRegimes, outsideAvailability, transitionWindows } from '../../shared/recurring';
import { assertNoAssignments } from '../../worker/teacher-assignments';
import { authorize } from '../../worker/rbac';
import { ACTIVE_USER_WITH_ROLE_SQL } from '../core/queries';
import { effectiveScope } from '../../contracts/effective-grants';
import { validJoinUrl } from '../subscriptions/keys';
import { bool, expected, fail, has, keyList, minutes, oneOf, queueTeacher, teacherUser, text, zone } from './create-ops';
import { REASON_TEXT } from '../../shared/reason-text';
import { canonicalFamilyId, getFamilyScoped } from '../families/queries';
import { DEFAULT_AVAILABILITY_TZ, GENDER_KEYS, LANGUAGE_KEYS, OCCURRENCES_DEFAULT_DAYS, OCCURRENCES_MAX_DAYS, SUBJECT_KEYS, SUSPEND_REASON_KEYS } from './keys';
import {
  AVAILABILITY_SNAPSHOT_SQL, availabilityOf, spansOf, availabilitySnapshot, expandAvailability, getTeacherScoped, OWN_ACTIVE_TEACHER_SQL, ratesOf, TEACHER_EXISTS_SQL, teacherScopeWhere,
  type AvailabilityRow, type AvailabilityPeriod, type TeacherRow,
} from './queries';

type Input = Record<string, unknown>;

// The row's timestamp doubles as its optimistic version. Advance it in D1
// even if two writes see the same millisecond or a request's clock is behind.
function nextTeacherVersionSql(now: '?2' | '?3'): string {
  return `CASE WHEN julianday(updated_at) >= julianday(${now})
    THEN strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds') ELSE ${now} END`;
}

export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
}

// ---------- تحقق المدخلات ----------

async function commit(tx: Tx): Promise<void> {
  try {
    await tx.commit();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/UNIQUE constraint failed: teachers\.user_id/i.test(msg)) throw new ApiError('conflict', REASON_TEXT.teacher_user_already_linked, 'teacher_user_already_linked');
    if (/UNIQUE constraint failed: teacher_rates/i.test(msg)) throw new ApiError('conflict', REASON_TEXT.teacher_rate_exists, 'teacher_rate_exists');
    if (/UNIQUE constraint failed/i.test(msg)) throw new ApiError('conflict', REASON_TEXT.duplicate_record, 'duplicate_record');
    throw e;
  }
}

// ---------- القراءة ----------

function teacherView(t: TeacherRow) {
  return {
    id: t.id,
    user_id: t.user_id,
    name: t.name,
    gender: t.gender,
    subjects: JSON.parse(t.subjects) as string[],
    languages: JSON.parse(t.languages) as string[],
    max_weekly_minutes: t.max_weekly_minutes,
    active: t.active === 1,
    updated_at: t.updated_at,
  };
}

/** الشكل اللي بيروح للشاشة: فترة واحدة بسطر واحد — نصّي الفترة العابرة متجمّعين في `ids`. */
/** `id` = عنوان الفترة في المسار (PATCH/DELETE /availability/:slotId) — أول صف فيها؛ الخدمة بتلاقي الفترة كلها من الصف ده. */
const periodView = (p: AvailabilityPeriod) => ({
  id: p.ids[0]!, span_id: p.span_id, ids: p.ids, weekday: p.weekday, start_local: p.start_local, end_local: p.end_local,
  tz: p.tz, overnight: p.overnight, broken: p.broken, updated_at: p.updated_at,
});

/** المدرسين جوه النطاق (المدرس ← ملفه بس). */
export async function listTeachers(ctx: Ctx, q: { active?: string; name?: string }) {
  const s = teacherScopeWhere(ctx.auth);
  const active = q.active === undefined ? null : q.active === 'true' ? 1 : q.active === 'false' ? 0 : fail('active must be true/false');
  // بحث الاسم من الطبقة المشتركة — على السيرفر على كل المدرسين.
  const nameClause = q.name ? nameSearchClause('name', q.name) : null;
  const nameSql = nameClause ? ' AND ' + nameClause.sql : '';
  const { results } = await ctx.db
    .prepare(`SELECT * FROM teachers WHERE deleted_at IS NULL AND ${s.sql} ${active === null ? '' : 'AND active = ?'}${nameSql} ORDER BY name, id LIMIT 500`)
    .bind(...s.params, ...(active === null ? [] : [active]), ...(nameClause ? nameClause.params : []))
    .all<TeacherRow>();
  return { teachers: results.map(teacherView) };
}

const canSeeJoinUrl=(auth:Authorization,t:TeacherRow)=>{
  const scope=effectiveScope(auth.principal,'subscriptions.attendance');
  return scope==='all'||(scope==='own'&&auth.principal.kind==='user'&&auth.principal.role==='teacher'&&t.user_id===auth.principal.userId&&t.active===1);
};

export async function getProfile(ctx: Ctx, id: string) {
  const t = await getTeacherScoped(ctx.db, ctx.auth, id);
  return { teacher: teacherView(t), availability: spansOf(await availabilityOf(ctx.db, id)).map(periodView), ...(canSeeJoinUrl(ctx.auth,t) ? { default_join_url: t.default_join_url ?? null } : {}) };
}

/** 0092 — الرابط الافتراضي لحصص المدرس: المدرس لنفسه (own)، والتنسيق والإدارة (all) — نفس صلاحية الإتاحة. */
export async function setDefaultJoinUrl(ctx: Ctx, teacherId: string, input: Input) {
  const raw = input.default_join_url;
  const url = raw === null || raw === '' ? null : typeof raw === 'string' ? raw.trim() : undefined;
  if (url === undefined || (url !== null && !validJoinUrl(url))) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'default_join_url');
  await availabilityWriter(ctx.db, ctx.tx, ctx.auth, teacherId);
  const t = await getTeacherScoped(ctx.db, ctx.auth, teacherId);
  if ((t.default_join_url ?? null) !== url) {
    ctx.tx.run(`UPDATE teachers SET default_join_url = ?2, updated_at = ${nextTeacherVersionSql('?3')} WHERE id = ?1 AND deleted_at IS NULL`, [teacherId, url, ctx.now.toISOString()], {
      entity: 'teachers', entityId: teacherId, action: 'default_join_url', before: { default_join_url: t.default_join_url ?? null }, after: { default_join_url: url },
    });
    await commit(ctx.tx);
  }
  return getProfile(ctx, teacherId);
}

/** «بياناتي» — ملف المدرس المربوط بالحساب ده. */
export async function getMine(ctx: Ctx) {
  const p = ctx.auth.principal;
  if (p.kind !== 'user') throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const row = await ctx.db.prepare('SELECT id FROM teachers WHERE user_id = ?1 AND deleted_at IS NULL').bind(p.userId).first<{ id: string }>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return getProfile(ctx, row.id);
}

/**
 * منطقة العميل للعرض: `client_tz` صريحة، أو `family_id` ← منطقة الكارت النهائي بصلاحية families.read
 * لنفس الشخص (المبيعات ← كروتها بس). بيقرا بالـ helpers في families/queries.ts.
 */
async function clientZone(ctx: Ctx, q: { client_tz?: string; family_id?: string }): Promise<string | null> {
  if (q.client_tz && q.family_id) fail('send client_tz or family_id, not both');
  if (q.client_tz) return zone(q.client_tz, 'client_tz');
  if (!q.family_id) return null;
  // authorize بترمي forbidden لو الدور مالوش families.read؛ null بترجع مع public بس — الشرط ده للوضوح.
  const famAuth = authorize(ctx.auth.principal, 'families.read');
  if (!famAuth) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const f = await getFamilyScoped(ctx.db, famAuth, await canonicalFamilyId(ctx.db, q.family_id));
  if (!f.timezone) fail('family has no timezone yet; set it on the card or send client_tz');
  return f.timezone;
}

/** الإتاحة كمواعيد فعلية لكل تاريخ، بتوقيت مصر + توقيت العميل جنب بعض. */
export async function getOccurrences(ctx: Ctx, id: string, q: { from?: string; days?: string; client_tz?: string; family_id?: string }) {
  // البارامتر الغريب بيترفض بالاسم (قرار المالك ٨ ديسمبر ٢٠٢٦: فلتر بيتجاهل بصمت = أرقام مش مفلترة).
  const stray = strayQueryParam(q as Record<string, unknown>, ['from', 'days', 'client_tz', 'family_id']);
  if (stray) throw new ApiError('validation', REASON_TEXT.query_param_unsupported, 'query_param_unsupported', stray);
  const t = await getTeacherScoped(ctx.db, ctx.auth, id);
  if (!isIsoDate(q.from)) fail('from must be YYYY-MM-DD');
  const days = q.days === undefined ? OCCURRENCES_DEFAULT_DAYS : Number(q.days);
  if (!Number.isInteger(days) || days < 1 || days > OCCURRENCES_MAX_DAYS) fail(`days must be 1..${OCCURRENCES_MAX_DAYS}`);
  const clientTz = await clientZone(ctx, q);
  const occurrences = t.active === 1 ? expandAvailability(await availabilityOf(ctx.db, id), q.from!, days, clientTz) : [];
  return { teacher_id: id, active: t.active === 1, from: q.from, days, client_tz: clientTz, occurrences };
}

// ---------- الكتابة: الملف ----------

export async function createTeacher(ctx: Ctx, input: Input) {
  const id = await queueTeacher(ctx, input, true);
  await commit(ctx.tx);
  return getProfile(ctx, id);
}

export async function updateTeacher(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const before = await getTeacherScoped(db, auth, id);
  const exp = expected(input.expected_updated_at);
  if (exp !== before.updated_at) throw new ApiError('conflict', 'teacher changed since you loaded it; reload', 'record_changed');

  const set: Record<string, unknown> = {};
  if (has(input, 'user_id')) set.user_id = await teacherUser(db, input.user_id);
  if (has(input, 'name')) set.name = text(input.name, 'name', MAX_NAME_UNITS);
  if (has(input, 'gender')) set.gender = oneOf(input.gender, GENDER_KEYS, 'gender');
  if (has(input, 'subjects')) set.subjects = keyList(input.subjects, SUBJECT_KEYS, 'subjects');
  if (has(input, 'languages')) set.languages = keyList(input.languages, LANGUAGE_KEYS, 'languages');
  if (has(input, 'max_weekly_minutes')) set.max_weekly_minutes = minutes(input.max_weekly_minutes);
  if (has(input, 'active')) set.active = bool(input.active, 'active') ? 1 : 0;

  const b = before as unknown as Input;
  const fields = Object.keys(set).filter((k) => set[k] !== b[k]);
  if (fields.length === 0) return getProfile(ctx, id);
  const at = now.toISOString();
  tx.expect('teachers', id, exp);
  if (fields.includes('user_id') && set.user_id) tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [set.user_id, 'teacher']);
  if ((fields.includes('active') && set.active === 0) || (fields.includes('user_id') && set.user_id === null)) await protectAssignments(db, tx, id, now);
  // H-03: تفعيل الملف = رفع تعليق الطوارئ عن الحساب اللي مربوط بيه **بعد** التعديل بس. حساب قديم اتفك أو اتنقل منه الملف بيفضل معلق
  // (لحد قرار صريح). الجلسات القديمة ميتة في كل الأحوال (لازم دخول جديد).
  const liftUser = (fields.includes('user_id') ? set.user_id : before.user_id) as string | null;
  if (fields.includes('active') && set.active === 1 && liftUser) {
    tx.run(`UPDATE teacher_suspensions SET lifted_at = ?3, updated_at = ?3 WHERE teacher_id = ?1 AND lifted_at IS NULL AND (user_id = ?2 OR (user_id IS NULL AND ?2 IS NULL))`, [id, liftUser, now.toISOString()], {
      entity: 'teacher_suspensions', entityId: id, action: 'lift', after: { teacher_id: id, user_id: liftUser },
    });
  }
  tx.run(
    `UPDATE teachers SET ${fields.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ${nextTeacherVersionSql('?2')} WHERE id = ?1 AND updated_at = ?${fields.length + 3}`,
    [id, at, ...fields.map((k) => set[k]), exp],
    {
      entity: 'teachers', entityId: id, action: 'update',
      before: Object.fromEntries(fields.map((k) => [k, b[k]])),
      after: Object.fromEntries(fields.map((k) => [k, set[k]])),
    },
  );
  await commit(tx);
  return getProfile(ctx, id);
}

// ---------- الكتابة: الإتاحة ----------

interface Slot {
  weekday: number;
  start_local: string;
  end_local: string;
  tz: string;
}

/** أقصى عدد فترات نشطة لكل مدرس (حد الـ CPU في عرض الإتاحة — CLAUDE.md §٥). */
export const MAX_SLOTS_PER_TEACHER = 100;

/**
 * `allowOvernight` (الإضافة بس): end < start = فترة عابرة لنص الليل ← بترجع سطرين
 * (لحد 24:00 اليوم ده + من 00:00 اليوم اللي بعده). end '00:00' = لحد 24:00.
 */
function slotInput(input: Input, base?: Slot, allowOvernight = false): Slot[] {
  const s: Slot = base ? { ...base } : { weekday: -1, start_local: '', end_local: '', tz: DEFAULT_AVAILABILITY_TZ };
  if (!base || has(input, 'weekday')) {
    if (!Number.isInteger(input.weekday) || (input.weekday as number) < 0 || (input.weekday as number) > 6) fail('weekday must be 0..6 (0 = Sunday)');
    s.weekday = input.weekday as number;
  }
  if (!base || has(input, 'start_local')) {
    if (!isLocalTime(input.start_local)) fail('start_local must be HH:MM (00:00..23:59)');
    s.start_local = input.start_local as string;
  }
  if (!base || has(input, 'end_local')) {
    if (!isLocalTime(input.end_local, true)) fail('end_local must be HH:MM (up to 24:00)');
    s.end_local = input.end_local as string;
  }
  if (has(input, 'tz')) s.tz = canonicalZone(zone(input.tz, 'tz'));
  // يوم كامل لازم صريح 00:00–24:00؛ 00:00–00:00 مرفوض (مراجعة ChatGPT).
  if (allowOvernight && s.end_local === '00:00' && s.start_local !== '00:00') s.end_local = '24:00';
  if (s.end_local > s.start_local) return [s];
  if (!allowOvernight || s.end_local === s.start_local) fail('end_local must be after start_local');
  return [
    { ...s, end_local: '24:00' },
    { ...s, weekday: (s.weekday + 1) % 7, start_local: '00:00' },
  ];
}

/**
 * فترة متداخلة لنفس المدرس في نفس اليوم (غير الفترات دي نفسها). مقارنة الأوقات كنص صح لأن كل فترات المدرس
 * بمنطقة واحدة (TZ_MISMATCH_SQL) — مراجعة ChatGPT (أ).
 */
const OVERLAP_SQL = `SELECT 1 FROM teacher_availability WHERE teacher_id = ?1 AND weekday = ?2 AND deleted_at IS NULL
  AND start_local < ?4 AND end_local > ?3 AND id NOT IN (SELECT value FROM json_each(?5))`;
/** فترة نشطة بمنطقة تانية. منطقة واحدة لكل مدرس؛ تغييرها = حذف الفترات وإضافتها تاني. */
const TZ_MISMATCH_SQL = `SELECT 1 FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL AND tz <> ?2
  AND id NOT IN (SELECT value FROM json_each(?3))`;
/** عدد الفترات النشطة بعد الإضافة لسه جوه الحد. */
const SLOT_LIMIT_SQL = `SELECT 1 WHERE (SELECT COUNT(*) FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL) + ?2 <= ?3`;

/** قيود الفترات: نفس المنطقة + مفيش تداخل (+ الحد في الإضافة) — قبل الكتابة، وتاني جوه الـ batch بـ tx.assert. */
async function checkSlots(db: D1Database, tx: Tx, teacherId: string, slots: Slot[], selfIds: string[], adding: number) {
  const self = JSON.stringify(selfIds);
  const tz = slots[0]!.tz;
  const mismatch = await db.prepare(`SELECT tz FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL AND tz <> ?2
    AND id NOT IN (SELECT value FROM json_each(?3)) LIMIT 1`).bind(teacherId, tz, self).first<{ tz: string }>();
  if (mismatch) throw new ApiError('conflict', REASON_TEXT.invalid_state, 'invalid_state');
  tx.assert(`SELECT 1 WHERE NOT EXISTS (${TZ_MISMATCH_SQL})`, [teacherId, tz, self]);
  if (adding) {
    const n = await db.prepare('SELECT COUNT(*) AS n FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL').bind(teacherId).first<{ n: number }>();
    if (n!.n + adding > MAX_SLOTS_PER_TEACHER) throw new ApiError('conflict', REASON_TEXT.invalid_limit, 'invalid_limit');
    tx.assert(SLOT_LIMIT_SQL, [teacherId, adding, MAX_SLOTS_PER_TEACHER]);
  }
  for (const s of slots) {
    const p = [teacherId, s.weekday, s.start_local, s.end_local, self];
    if (await db.prepare(OVERLAP_SQL).bind(...p).first()) throw new ApiError('conflict', REASON_TEXT.invalid_state, 'invalid_state');
    tx.assert(`SELECT 1 WHERE NOT EXISTS (${OVERLAP_SQL})`, p);
  }
}


/**
 * مين يكتب في إتاحة المدرس ده. المدرس (own): لازم الملف نشط ولسه مربوط بحسابه — قبل الكتابة،
 * وتاني جوه نفس الـ batch (لو الإدارة فكت الربط أو عطّلت الملف بين القراية والـ commit ← الكتابة كلها بتترفض).
 * الإدارة والتنسيق (all) يقدروا يعدّلوا إتاحة مدرس متعطل.
 */
async function availabilityWriter(db: D1Database, tx: Tx, auth: Authorization, teacherId: string): Promise<void> {
  const t = await getTeacherScoped(db, auth, teacherId);
  if (auth.scope !== 'own') return;
  if (t.active !== 1) throw new ApiError('forbidden', 'teacher profile is inactive', 'teacher_unavailable');
  tx.assert(OWN_ACTIVE_TEACHER_SQL, [teacherId, (auth.principal as { userId: string }).userId]);
}

/**
 * حماية الحجوزات (شرط مهمة ٥ لمهمة ٦ و٧ — قرار نقطة ٦): أي إضافة أو تعديل أو حذف فترة بيطلّع تجربة محجوزة جاية، أو حصة
 * مجدولة جاية، أو جدول اشتراك نشط برّا الإتاحة ← 409 بالعدد (`affected_trials=N affected_lessons=M affected_schedules=K`)،
 * من غير تأكيد بسبب (الحل: تأجيل/إلغاء/نقل الأول).
 * التجارب والحصص المحددة (المتأجلة) بلحظات UTC لكل تاريخ؛ الجداول المتكررة على كل فترات التوقيت الصيفي في السنة
 * (والحصص المتولدة منها بتتعد مع جدولها). جوه الـ batch: لقطات دقيقة للتجارب والحصص والاشتراكات والإتاحة اللي اتفحصت —
 * أي حجز/تأجيل/اشتراك في نفس اللحظة ← التعديل كله بيترفض؛ والحجز من ناحيته بيتأكد إن الفترات متغيرتش.
 */
async function protectBookings(
  db: D1Database, tx: Tx, teacherId: string, current: readonly AvailabilityRow[], next: readonly AvailabilityRow[], now: Date,
) {
  const nowIso = now.toISOString();
  const [trials, lessons, rec] = await Promise.all([
    upcomingBookedTrials(db, teacherId, nowIso), upcomingLessons(db, teacherId, nowIso), reservingRecurring(db, { teacherId }),
  ]);
  // H-01: كل لقطة من نفس الصفوف اللي اتفحصت.
  tx.assert(UPCOMING_BOOKED_SNAPSHOT_SQL, [teacherId, nowIso, bookedSnapshot(trials)]);
  tx.assert(UPCOMING_LESSONS_SNAPSHOT_SQL, [teacherId, nowIso, lessonsSnapshot(lessons)]);
  tx.assert(TEACHER_RESERVING_SNAPSHOT_SQL, [teacherId, rec.snapshot]);
  tx.assert(AVAILABILITY_SNAPSHOT_SQL, [teacherId, availabilitySnapshot(current)]); // M-02: الإتاحة كلها زي ما اتقرت
  const tz = next[0]?.tz ?? DEFAULT_AVAILABILITY_TZ;
  const inside = (start: number, end: number) => {
    const occ = expandAvailability(next, addDays(localDate(new Date(start), tz), -1), 3, null);
    return occ.some((o) => Date.parse(o.starts_at) <= start && Date.parse(o.ends_at) >= end);
  };
  const outTrials = trials.filter((t) => !inside(Date.parse(t.starts_at), Date.parse(t.starts_at) + t.duration_min * 60_000)).length;
  const schedules = rec.items;
  const outSet = new Set<string>();
  if (schedules.length) {
    const slots = next.map((r) => fromRange(r.id, r.weekday, r.start_local, r.end_local, r.tz));
    const zones = [tz, ...schedules.map((x) => x.tz)];
    for (const r of outsideAvailability(schedules, slots, offsetRegimes(zones, now))) outSet.add(r);
    // H-02: حوالين كل تغيير توقيت — كل تاريخ بالتحويل الفعلي.
    for (const [a, b] of transitionWindows(zones, now)) {
      for (const it of schedules) if (occurrencesIn(it, a, b).some((x) => !inside(x.start, x.end))) outSet.add(it.ref);
    }
  }
  const mine = new Set(schedules.map((x) => x.ref.replace(/^schedule:/, '')));
  // M-01: الحصة المتولدة من جدول المدرس ده بتتحسب بالجدول؛ أي حصة تانية (متأجلة، تعويض، أو هو بديل فيها) بميعادها الفعلي.
  const outLessons = lessons.filter((l) => {
    if (l.schedule_id && mine.has(l.schedule_id) && l.teacher_id === l.sub_teacher_id) return outSet.has(`schedule:${l.schedule_id}`);
    const s = Date.parse(l.starts_at);
    return !inside(s, s + l.duration_min * 60_000);
  }).length;
  if (outTrials || outLessons || outSet.size) {
    throw new ApiError(
      'conflict',
      `affected_trials=${outTrials} affected_lessons=${outLessons} affected_schedules=${outSet.size}: bookings would fall outside availability; reschedule, cancel or move them first`,
      'teacher_unavailable',
      undefined,
      undefined,
      undefined,
      { trials: outTrials, lessons: outLessons, schedules: outSet.size },
    );
  }
}

/**
 * تعطيل المدرس أو فك حسابه (backlog مهمة ٦): ممنوع وعليه حجوزات جاية ← 409 بالعدد لحد ما تتنقل أو تتلغي
 * (src/worker/teacher-assignments.ts). للطوارئ: suspendTeacher.
 */
async function protectAssignments(db: D1Database, tx: Tx, teacherId: string, now: Date) {
  await assertNoAssignments(db, tx, teacherId, now, 'reassign or cancel them before deactivating or unlinking this teacher (or use emergency suspend)');
}

/**
 * تعليق طوارئ (M-06 — الإدارة والمالك، teachers.write): الملف بيتعطل **فورًا** حتى لو عليه حجوزات — الحجز الجديد عليه
 * بيتمنع (BOOKABLE_TEACHER_SQL) ووصول المدرس لطلابه بيقف (TEACHER_IDS_OF_USER_SQL)، والحجوزات والسجل بيفضلوا زي ما هم.
 * السبب مفتاح ثابت + ملاحظة مكتوبة إجبارية في audit. H-03: الدخول والجلسة الشغالة بيترفضوا من لحظة الـ commit (TEACHER_LOGIN_ALLOWED_SQL
 * في core + سطر teacher_suspensions)؛ الحدث teacher.suspended ← core بيلغي الجلسات نفسها (auth_version — تنضيف)، وtasks بتعمل
 * مهمة إعادة توزيع واحدة للتنسيق.
 */
/** سجل تعليق الطوارئ للمدرس: السبب والملاحظة ومين عمله وامتى.
 *  المصدر: teacher_suspensions (سطر لكل تعليق، مربوط بحساب أو لأ). السجلات القديمة اللي اتكتبت قبل 0170
 *  ملهاش سبب في الجدول، فبنكمّلها من audit_log. صلاحية teachers.write بنطاق كامل: بيانات إدارية حساسة. */
export async function listTeacherSuspensions(ctx: Ctx, id: string) {
  const { db, auth } = ctx;
  const p = auth.principal;
  if (p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin') || auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  await getTeacherScoped(db, auth, id);
  const rows = (await db.prepare("SELECT s.id, s.user_id, s.suspended_at, s.lifted_at, s.reason_key, s.note, s.actor, u.name AS actor_name FROM teacher_suspensions s LEFT JOIN users u ON u.id = substr(s.actor, 6) WHERE s.teacher_id = ?1 AND s.deleted_at IS NULL ORDER BY s.suspended_at DESC LIMIT 50").bind(id).all()).results as { id: string; user_id: string | null; suspended_at: string; lifted_at: string | null; reason_key: string | null; note: string | null; actor: string | null; actor_name: string | null }[];
  // مطابقة بالثانية: سطر الجدول والـaudit بيتكتبوا في نفس اللحظة، لكن ممكن يختلفوا في أجزاء الثانية.
  const known = new Set(rows.map((r) => r.suspended_at.slice(0, 19)));
  const legacy = (await db.prepare("SELECT a.id, a.at, a.actor, a.after_json, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = substr(a.actor, 6) WHERE a.entity='teachers' AND a.entity_id=?1 AND a.action='emergency_suspend' ORDER BY a.at DESC LIMIT 50").bind(id).all()).results as { id: string; at: string; actor: string; after_json: string | null; actor_name: string | null }[];
  const out = rows.map((r) => ({ id: r.id, at: r.suspended_at, lifted_at: r.lifted_at, actor_name: r.actor_name, reason_key: r.reason_key, note: r.note, linked_account: r.user_id !== null, legacy: false }));
  for (const r of legacy) {
    if (known.has(r.at.slice(0, 19))) continue;
    let a: Record<string, unknown> = {};
    try { a = r.after_json ? JSON.parse(r.after_json) as Record<string, unknown> : {}; } catch { a = {}; }
    out.push({ id: r.id, at: r.at, lifted_at: null, actor_name: r.actor_name, reason_key: typeof a.reason_key === 'string' ? a.reason_key : null, note: typeof a.note === 'string' ? a.note : null, linked_account: typeof a.user_id === 'string', legacy: true });
  }
  out.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  return out;
}

export async function suspendTeacher(ctx: Ctx, id: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const before = await getTeacherScoped(db, auth, id);
  const exp = expected(input.expected_updated_at);
  if (exp !== before.updated_at) throw new ApiError('conflict', 'teacher changed since you loaded it; reload', 'record_changed');
  if (before.active !== 1) throw new ApiError('conflict', 'teacher is already inactive', 'teacher_already_inactive');
  const reasonKey = oneOf(input.reason_key, SUSPEND_REASON_KEYS, 'reason_key');
  const note = text(input.note, 'note', 300);
  if (note.length < 5) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'note');
  const at = now.toISOString();
  tx.expect('teachers', id, exp);
  // H-03: سطر تعليق على الحساب (teacher_suspensions — append-only) في نفس الـ batch ← جلسات الحساب القديمة ميتة من لحظة الـ commit
  // وللأبد، والدخول ممنوع لحد ما التعليق يترفع. سطر لكل تعليق: نقل الملف لحساب تاني وتعليقه مبيكتبش فوق تعليق الحساب الأول.
  tx.run(`UPDATE teachers SET active = 0, updated_at = ${nextTeacherVersionSql('?2')} WHERE id = ?1 AND updated_at = ?3`, [id, at, exp], {
    entity: 'teachers', entityId: id, action: 'emergency_suspend', before: { active: 1 }, after: { active: 0, reason_key: reasonKey, note, user_id: before.user_id },
  });
  // كل تعليق بيسيب سطر — مربوط بحساب أو لأ — ومعاه السبب والملاحظة ومين عمله (المصدر الدائم للحقيقة).
  {
    const sid = ulid();
    tx.run(
      `INSERT INTO teacher_suspensions (id, teacher_id, user_id, suspended_at, reason_key, note, actor, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?4, ?7, ?4)`,
      [sid, id, before.user_id, at, reasonKey, note, tx.actor],
      { entity: 'teacher_suspensions', entityId: sid, action: 'create', after: { teacher_id: id, user_id: before.user_id, reason_key: reasonKey } },
    );
  }
  tx.emit('teacher.suspended', { teacherId: id, userId: before.user_id, reasonKey, suspendedAt: at });
  await commit(tx);
  return getProfile(ctx, id);
}

/** شكل AvailabilityRow لفترة لسه متكتبتش (للحماية). */
const draftRow = (teacherId: string, id: string, s: Slot, spanId: string | null = null): AvailabilityRow => ({ id, teacher_id: teacherId, ...s, span_id: spanId, updated_at: '' });

/** فترة جديدة. فترة عابرة لنص الليل (end < start) بتتكتب سطرين في نفس الـ batch (يا الاتنين يا ولا واحد). */
/** حقائق الفترة زي ما بتتسجل في الـaudit — الاتنين في سطر واحد. */
const periodFacts = (ids: readonly string[], slots: readonly Slot[], spanId: string | null) => ({
  ids: [...ids], span_id: spanId, weekday: slots[0]!.weekday, start_local: slots[0]!.start_local,
  end_local: slots[slots.length - 1]!.end_local, tz: slots[0]!.tz,
});
// حارس «النصّين موجودين مع بعض» مش tx.assert: حراس الـtx بتتنفذ **قبل** الكتابة في نفس الـbatch،
// فالعدّاد هيلاقي صفر. الضمان أقوى وأبسط: النصّين بيتكتبوا في **جملة واحدة** (INSERT بمجموعتين أو UPDATE بـCASE)،
// فالـbatch يا بيكتب الاتنين يا ولا حاجة — والفهرس الفريد الجزئي بيمنع صف تالت أو نص مكرر.

/** سطر INSERT واحد للفترة كلها: عشان الـaudit يبقى سطر واحد مش سطرين لعملية واحدة. */
function insertPeriod(tx: Tx, teacherId: string, ids: readonly string[], slots: readonly Slot[], spanId: string | null, at: string) {
  const values = slots.map((_, i) => `(?${i * 9 + 1},?${i * 9 + 2},?${i * 9 + 3},?${i * 9 + 4},?${i * 9 + 5},?${i * 9 + 6},?${i * 9 + 7},?${i * 9 + 8},?${i * 9 + 9},?${i * 9 + 8})`).join(',');
  tx.run(
    `INSERT INTO teacher_availability (id, teacher_id, weekday, start_local, end_local, tz, span_id, created_at, created_by, updated_at) VALUES ${values}`,
    slots.flatMap((s, i) => [ids[i], teacherId, s.weekday, s.start_local, s.end_local, s.tz, spanId, at, tx.actor]),
    { entity: 'teacher_availability', entityId: spanId ?? ids[0]!, action: 'create', after: periodFacts(ids, slots, spanId) },
  );
}

export async function addAvailability(ctx: Ctx, teacherId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  if (has(input, 'span_id')) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'span_id');
  await availabilityWriter(db, tx, auth, teacherId);
  const slots = slotInput(input, undefined, true);
  const spanId = slots.length === 2 ? ulid() : null; // السيرفر بس بيولّدها، والعميل مبيبعتهاش
  const ids = slots.map(() => ulid());
  const at = now.toISOString();
  tx.assert(TEACHER_EXISTS_SQL, [teacherId]);
  await checkSlots(db, tx, teacherId, slots, ids, slots.length);
  const current = await availabilityOf(db, teacherId);
  await protectBookings(db, tx, teacherId, current, [...current, ...slots.map((s, i) => draftRow(teacherId, ids[i]!, s, spanId))], now);
  insertPeriod(tx, teacherId, ids, slots, spanId, at);
  await commit(tx);
  return getProfile(ctx, teacherId);
}

async function slotOf(db: D1Database, teacherId: string, slotId: string): Promise<AvailabilityRow> {
  const r = await db
    .prepare('SELECT id, teacher_id, weekday, start_local, end_local, tz, span_id, updated_at FROM teacher_availability WHERE id = ?1 AND teacher_id = ?2 AND deleted_at IS NULL')
    .bind(slotId, teacherId)
    .first<AvailabilityRow>();
  if (!r) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return r;
}

/**
 * تعديل **الفترة** مش الصف: أي نص من نصّي الفترة العابرة بيفتح الفترة كلها، والكتابة في transaction واحدة.
 * الفترة العادية اللي بقت عابرة = صف جديد بنفس الـspan؛ والعابرة اللي بقت عادية = الصف التاني بيتشال.
 */
export async function updateAvailability(ctx: Ctx, teacherId: string, slotId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  if (has(input, 'span_id')) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'span_id');
  await availabilityWriter(db, tx, auth, teacherId);
  await slotOf(db, teacherId, slotId); // موجود؟
  const rows = await availabilityOf(db, teacherId);
  const period = spansOf(rows).find((p) => p.ids.includes(slotId));
  if (!period) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const exp = expected(input.expected_updated_at);
  if (exp !== period.updated_at) throw new ApiError('conflict', REASON_TEXT.record_changed, 'record_changed');
  // الفترة العابرة بتتعدّل بطرفيها مع بعض: تعديل طرف واحد بس بيخلّي الفترة نص مكسور من غير ما حد يقصد.
  if (period.ids.length === 2 && has(input, 'start_local') !== has(input, 'end_local')) {
    throw new ApiError('validation', REASON_TEXT.span_partial_edit, 'span_partial_edit');
  }
  const old: Slot = { weekday: period.weekday, start_local: period.start_local, end_local: period.end_local, tz: period.tz };
  const next = slotInput(input, old, true); // التعديل بقى بيسمح بفترة عابرة لنص الليل
  const sameShape = next.length === period.ids.length && next[0]!.weekday === period.weekday
    && next[0]!.start_local === period.start_local && next[next.length - 1]!.end_local === period.end_local && next[0]!.tz === period.tz;
  if (sameShape) return getProfile(ctx, teacherId);
  const at = now.toISOString();
  const periodRows = rows.filter((r) => period.ids.includes(r.id));
  const newSpan = next.length === 2 ? (period.span_id ?? ulid()) : null;
  const ids = next.map((_, i) => period.ids[i] ?? ulid());
  tx.expect('teacher_availability', periodRows[0]!.id, periodRows[0]!.updated_at);
  if (periodRows[1]) tx.expect('teacher_availability', periodRows[1].id, periodRows[1].updated_at);
  await checkSlots(db, tx, teacherId, next, period.ids, 0);
  const others = rows.filter((r) => !period.ids.includes(r.id));
  await protectBookings(db, tx, teacherId, rows, [...others, ...next.map((s, i) => draftRow(teacherId, ids[i]!, s, newSpan))], now);
  const firstId = period.ids[0]!, secondId = period.ids[1];
  const facts = { before: periodFacts(period.ids, period.ids.length === 2 ? [old, old] : [old], period.span_id), after: periodFacts(ids, next, newSpan) };
  if (next.length === 2 && secondId) {
    // عابرة ← عابرة: الصفين بيتحركوا بجملة واحدة (سطر audit واحد).
    tx.run(
      `UPDATE teacher_availability SET weekday = CASE id WHEN ?1 THEN ?3 WHEN ?2 THEN ?4 END,
         start_local = CASE id WHEN ?1 THEN ?5 WHEN ?2 THEN ?6 END,
         end_local = CASE id WHEN ?1 THEN ?7 WHEN ?2 THEN ?8 END,
         tz = ?9, span_id = ?10, updated_at = ?11
       WHERE id IN (?1, ?2)`,
      [firstId, secondId, next[0]!.weekday, next[1]!.weekday, next[0]!.start_local, next[1]!.start_local, next[0]!.end_local, next[1]!.end_local, next[0]!.tz, newSpan, at],
      { entity: 'teacher_availability', entityId: newSpan!, action: 'update', ...facts },
    );
  } else if (secondId) {
    // عابرة ← عادية: الصف الأول بياخد الفترة كلها، والتاني بيتشال — جملة واحدة.
    tx.run(
      `UPDATE teacher_availability SET
         weekday = CASE id WHEN ?1 THEN ?3 ELSE weekday END,
         start_local = CASE id WHEN ?1 THEN ?4 ELSE start_local END,
         end_local = CASE id WHEN ?1 THEN ?5 ELSE end_local END,
         tz = ?6, span_id = CASE id WHEN ?1 THEN NULL ELSE span_id END,
         deleted_at = CASE id WHEN ?2 THEN ?7 ELSE deleted_at END, updated_at = ?7
       WHERE id IN (?1, ?2)`,
      [firstId, secondId, next[0]!.weekday, next[0]!.start_local, next[0]!.end_local, next[0]!.tz, at],
      { entity: 'teacher_availability', entityId: period.span_id!, action: 'update', ...facts, after: { ...facts.after, shape: 'merged' } },
    );
  } else if (next.length === 2) {
    // عادية ← عابرة: الصف الأول بياخد النص الأول والـspan الجديد، والنص التاني سطر جديد.
    // (استثناء واحد لازم: INSERT جملة لوحده، فالـaudit بيبقى سطرين على نفس الـspan — واحد update وواحد create.)
    tx.run(
      `UPDATE teacher_availability SET weekday = ?2, start_local = ?3, end_local = ?4, tz = ?5, span_id = ?6, updated_at = ?7 WHERE id = ?1`,
      [firstId, next[0]!.weekday, next[0]!.start_local, next[0]!.end_local, next[0]!.tz, newSpan, at],
      { entity: 'teacher_availability', entityId: newSpan!, action: 'update', ...facts, after: { ...facts.after, shape: 'split' } },
    );
    insertPeriod(tx, teacherId, [ids[1]!], [next[1]!], newSpan, at);
  } else {
    // عادية ← عادية.
    tx.run(
      `UPDATE teacher_availability SET weekday = ?3, start_local = ?4, end_local = ?5, tz = ?6, updated_at = ?2 WHERE id = ?1`,
      [firstId, at, next[0]!.weekday, next[0]!.start_local, next[0]!.end_local, next[0]!.tz],
      { entity: 'teacher_availability', entityId: firstId, action: 'update', before: { weekday: old.weekday, start_local: old.start_local, end_local: old.end_local, tz: old.tz }, after: { weekday: next[0]!.weekday, start_local: next[0]!.start_local, end_local: next[0]!.end_local, tz: next[0]!.tz } },
    );
  }
  await commit(tx);
  return getProfile(ctx, teacherId);
}

/** حذف **الفترة**: نصّي الفترة العابرة بيتشالوا مع بعض — مفيش نص يتيم. */
export async function removeAvailability(ctx: Ctx, teacherId: string, slotId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  await availabilityWriter(db, tx, auth, teacherId);
  await slotOf(db, teacherId, slotId);
  const rows = await availabilityOf(db, teacherId);
  const period = spansOf(rows).find((p) => p.ids.includes(slotId));
  if (!period) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  // QA 7 ديسمبر 2026: الحذف من غير expected_updated_at مسموح (DELETE من غير body) — بنستخدم آخر نسخة مقروءة
  // كشرط تفاؤلي، و`tx.expect` تحت بيمنع الكتابة لو الفترة اتغيّرت بين القراءة والكتابة. لو العميل بعت القيمة
  // بنحترمها ونرفض بـ409. الحماية الحقيقية من حذف فترة محجوزة هي protectBookings تحت، مش شرط النسخة.
  const exp = input.expected_updated_at === undefined ? period.updated_at : expected(input.expected_updated_at);
  if (exp !== period.updated_at) throw new ApiError('conflict', REASON_TEXT.record_changed, 'record_changed');
  const at = now.toISOString();
  for (const r of rows.filter((r) => period.ids.includes(r.id))) tx.expect('teacher_availability', r.id, r.updated_at);
  await protectBookings(db, tx, teacherId, rows, rows.filter((r) => !period.ids.includes(r.id)), now);
  tx.run(
    `UPDATE teacher_availability SET deleted_at = ?1, updated_at = ?1 WHERE id IN (${period.ids.map((_, i) => `?${i + 2}`).join(',')})`,
    [at, ...period.ids],
    {
      entity: 'teacher_availability', entityId: period.span_id ?? slotId, action: 'delete',
      before: { ids: period.ids, span_id: period.span_id, weekday: period.weekday, start_local: period.start_local, end_local: period.end_local, tz: period.tz },
      after: { deleted_at: at, updated_at: at },
    },
  );
  await commit(tx);
  return getProfile(ctx, teacherId);
}

// ---------- الأجور (payroll.* — الإدارة تكتب، والمدرس يشوف أجره بس) ----------

/** حد أمان ضد إدخال غلط بس (مش أجر) — ١٠٠ مليون قرش/سنت. القيمة الفعلية TODO §١٤ س١٠. */
export const RATE_SANITY_MAX = 100_000_000;

const rateView = (r: { id: string; rate_per_hour: number; currency: string; effective_from: string; updated_at: string }) => ({
  id: r.id, rate_per_hour: r.rate_per_hour, currency: r.currency, effective_from: r.effective_from, updated_at: r.updated_at,
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Operational lesson totals only, not payroll; service tokens do not receive individual totals.
export async function getHours(ctx: Ctx, teacherId: string, q: Record<string, string[]>) {
  if (ctx.auth.principal.kind !== 'user') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  if (Object.keys(q).some(k => k !== 'month') || (q.month !== undefined && q.month.length !== 1)) fail('invalid hours query parameters');
  const month = q.month?.[0] ?? localDate(ctx.now).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < '1001-01' || month > '9998-12') fail('month must be valid YYYY-MM (Cairo)');
  const row = await heldMinutesForTeacher(ctx.db, ctx.auth, teacherId, month);
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return { teacher_id: teacherId, month, taught_minutes: row.taught_minutes };
}

export async function listRates(ctx: Ctx, teacherId: string) {
  await getTeacherScoped(ctx.db, ctx.auth, teacherId); // نطاق payroll: المدرس ← ملفه بس
  return { teacher_id: teacherId, rates: (await ratesOf(ctx.db, teacherId)).map(rateView) };
}

/**
 * سعر جديد = سطر جديد بتاريخ بداية (القديم بيفضل للحسابات اللي فاتت).
 * TODO(§١٤ س١٠): القيمة نفسها من المالك، وهل بتتغير حسب المادة أو مدة الحصة — مفيش أي رقم في الكود أو الـ seed.
 */
export async function addRate(ctx: Ctx, teacherId: string, input: Input) {
  const { tx, now } = ctx;
  await getTeacherScoped(ctx.db, ctx.auth, teacherId); // نطاق payroll: المدرس ← ملفه بس
  const amount = input.rate_per_hour;
  if (!Number.isSafeInteger(amount) || (amount as number) < 0 || (amount as number) > RATE_SANITY_MAX) {
    fail(`rate_per_hour must be a whole number in minor units (cents/piasters), 0..${RATE_SANITY_MAX}`);
  }
  const currency = oneOf(input.currency, CURRENCIES, 'currency');
  if (!isIsoDate(input.effective_from)) fail('effective_from must be YYYY-MM-DD');
  const row = { teacher_id: teacherId, rate_per_hour: amount as number, currency, effective_from: input.effective_from as string };
  const id = ulid();
  const at = now.toISOString();
  tx.assert(TEACHER_EXISTS_SQL, [teacherId]);
  tx.run(
    `INSERT INTO teacher_rates (id, teacher_id, rate_per_hour, currency, effective_from, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?6)`,
    [id, teacherId, row.rate_per_hour, currency, row.effective_from, at, tx.actor],
    { entity: 'teacher_rates', entityId: id, action: 'create', after: row },
  );
  await commit(tx);
  return listRates(ctx, teacherId);
}
