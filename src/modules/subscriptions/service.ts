// منطق وحدة subscriptions — الكاتب الوحيد لـ packages و subscriptions و schedules و lessons.
// - الاشتراك على مستوى الطفل، بسعر **متنسخ** من price_list وقت الاشتراك (agreed_amount) — تغيير القائمة بعد كده مبيغيرهوش.
// - الجدول متكرر (وقت محلي + IANA): التضارب والاحتواء في الإتاحة بيتفحصوا على كل فترات التوقيت الصيفي في السنة
//   (src/shared/recurring.ts)، والمواعيد المحددة (تجارب، حصص متأجلة) لكل تاريخ لوحده.
// - الحصص بتتولد لأسبوعين قدام (وقت الاشتراك + job يومي) — idempotent: UNIQUE(schedule_id, local_date).
// - «المدرس/الطفل مشغول» من الواجهة المشتركة src/worker/teacher-busy.ts (قبل الكتابة + tx.assert جوه نفس الـ batch).
// - قاعدة الـ race: أي UPDATE بيعتمد على قيمة اتقرت ← tx.expect + `WHERE updated_at = ?`.
// - مفيش مهام هنا (tasks بتعملها من الأحداث). مفيش log لأي بيانات شخصية.
import { ApiError, type Authorization } from '../../contracts/api';
import type { HandlerTx, Tx } from '../../contracts/module';
import { CURRENCIES } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { addDays, CAIRO_TZ, canonicalZone, isIanaZone, isIsoDate, isLocalTime, localDate, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time';
import { fromRange, offsetRegimes, outsideAvailability, recurringConflicts, selfConflicts, type Recurring } from '../../shared/recurring';
import { assertChildFree, assertFreeAtCommit, assertTeacherFree, isFree } from '../../worker/teacher-busy';
import { scopeFor } from '../../contracts/permissions';
import { settingNumber } from '../core/queries';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, CHILD_IN_FAMILY_SQL, familyTimezones, getChildRef, getFamily } from '../families/queries';
import { computeStage, NOT_DISQUALIFIED_SQL } from '../pipeline/queries';
import {
  AVAILABILITY_SNAPSHOT_SQL, availabilityOf, availabilitySnapshot, BOOKABLE_TEACHER_SQL, expandAvailability, getTeacher, OWN_ACTIVE_TEACHER_SQL,
  SLOT_UNCHANGED_SQL, TEACHER_MAX_UNCHANGED_SQL, teacherIdByUser,
} from '../teachers/queries';
import { bookedSnapshot, CHILD_UPCOMING_SNAPSHOT_SQL, upcomingBookedTrials, upcomingChildTrials, UPCOMING_BOOKED_SNAPSHOT_SQL } from '../trials/queries';
import {
  CAPACITY_WARN_PERCENT_DEFAULT, CAPACITY_WARN_PERCENT_SETTING, CHANGED_BY_PARTY_KEYS, LESSON_HORIZON_DAYS_DEFAULT, LESSON_HORIZON_DAYS_SETTING,
  LESSON_STATUS_KEYS, LIST_LIMIT_MAX, STOP_REASON_KEYS, SYSTEM_STOP_REASON, type ChangedByParty,
} from './keys';
import {
  CHILD_RESERVING_SNAPSHOT_SQL, CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, currentPrice, currentPrices, getPackage, hoursReport, lessonScopeWhere,
  lessonsSnapshot, LESSON_UNCHANGED_SQL, listPackages, PRICE_CURRENT_SQL, reservingRecurring, reservingSnapshotOf, schedulesOf, subscriptionScopeWhere,
  SUBSCRIPTION_UNCHANGED_SQL, subscriptionsNeedingLessons, TEACHER_RESERVING_SNAPSHOT_SQL, upcomingChildLessons, upcomingLessons, UPCOMING_LESSONS_SNAPSHOT_SQL,
  usedWeeklyMinutes, USED_WEEKLY_MINUTES_UNCHANGED_SQL, type LessonRow, type PackageRow, type ScheduleRow, type SubscriptionRow,
} from './queries';

type Input = Record<string, unknown>;

export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
}

// ---------- تحقق المدخلات ----------

const fail = (m: string): never => {
  throw new ApiError('validation', m);
};
const has = (o: Input, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);
const isTeacherOwn = (auth: Authorization) => auth.scope === 'own' && auth.principal.kind === 'user' && auth.principal.role === 'teacher';
const isAdmin = (auth: Authorization) => auth.principal.kind === 'user' && (auth.principal.role === 'owner' || auth.principal.role === 'admin');
const cairoToday = (now: Date) => localDate(now, CAIRO_TZ);

function id(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v) fail(`${field} required`);
  return v as string;
}
function expected(v: unknown): string {
  if (typeof v !== 'string' || !v) fail('expected_updated_at required (reload)');
  return v as string;
}
function oneOf<T extends string>(v: unknown, keys: readonly T[], field: string): T {
  if (!(keys as readonly unknown[]).includes(v)) fail(`${field}: one of ${keys.join(', ')}`);
  return v as T;
}
function utcInstant(v: unknown, field: string): Date {
  if (typeof v !== 'string') fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime()) || d.toISOString() !== v) fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  if (d.getUTCSeconds() || d.getUTCMilliseconds()) fail(`${field} must be on a whole minute`);
  return d;
}
function note(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') fail('note must be text');
  const t = (v as string).trim();
  if (t.length > 1000) fail('note too long (max 1000)');
  return t || null;
}
const party = (v: unknown): ChangedByParty => oneOf(v, CHANGED_BY_PARTY_KEYS, 'changed_by_party');

async function commit(tx: Tx): Promise<void> {
  try {
    await tx.commit();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/family_closed|family_anonymized/.test(msg)) throw new ApiError('conflict', 'family was merged or anonymized; reload');
    if (/UNIQUE constraint failed: subscriptions\.replaces_subscription_id/i.test(msg)) throw new ApiError('conflict', 'this subscription was already changed');
    if (/UNIQUE constraint failed: lessons\./i.test(msg)) throw new ApiError('conflict', 'lessons changed at the same time; retry');
    throw e;
  }
}

// ---------- العرض ----------

/** الحقول المالية بتتشال من الرد لو الدور مش مسموحله (CLAUDE.md §١١) — agreed_amount للي معاه billing.read بس. */
const canSeeMoney = (auth: Authorization) =>
  auth.principal.kind === 'user' ? scopeFor(auth.principal.role, 'billing.read') !== null : auth.principal.scopes.includes('billing.read');

function localSide(startIso: string, endIso: string, tz: string) {
  const s = utcToZoned(new Date(startIso), tz);
  const e = utcToZoned(new Date(endIso), tz);
  return { tz, date: s.date, weekday: s.weekday, start: s.time, end: e.time, end_date: e.date };
}

async function subscriptionView(db: D1Database, auth: Authorization, s: SubscriptionRow, now: Date) {
  const [pkg, schedules] = await Promise.all([getPackage(db, s.package_id), schedulesOf(db, s.id)]);
  const today = localDate(now, s.schedule_tz);
  return {
    id: s.id,
    child_id: s.child_id,
    family_id: s.family_id,
    teacher_id: s.teacher_id,
    package: pkg ? { id: pkg.id, key: pkg.key, lesson_minutes: pkg.lesson_minutes, lessons_per_week: pkg.lessons_per_week } : null,
    ...(canSeeMoney(auth) ? { price_list_id: s.price_list_id, agreed_amount: s.agreed_amount, currency: s.currency } : {}),
    source: s.source,
    status: s.status,
    start_date: s.start_date,
    end_date: s.end_date,
    paused_at: s.paused_at,
    pause_return_date: s.pause_return_date,
    stop_reason_key: s.stop_reason_key,
    replaces_subscription_id: s.replaces_subscription_id,
    schedule_tz: s.schedule_tz,
    lessons_generated_until: s.lessons_generated_until,
    // العرض بتوقيت الجدول + مصر جنب بعض (أقرب ميعاد جاي — الفرق بيتغير مع التوقيت الصيفي).
    schedules: schedules.map((sc) => {
      let d = today;
      while (weekdayOf(d) !== sc.weekday) d = addDays(d, 1);
      const st = zonedToUtc(d, sc.start_local, sc.tz).toISOString();
      const en = new Date(Date.parse(st) + (pkg?.lesson_minutes ?? 0) * 60_000).toISOString();
      return { id: sc.id, weekday: sc.weekday, start_local: sc.start_local, tz: sc.tz, next: { starts_at: st, local: localSide(st, en, sc.tz), cairo: localSide(st, en, CAIRO_TZ) } };
    }),
    created_at: s.created_at,
    updated_at: s.updated_at,
  };
}

async function lessonViews(db: D1Database, rows: LessonRow[]) {
  const tz = await familyTimezones(db, rows.map((r) => r.family_id));
  return rows.map((l) => {
    const ends = new Date(Date.parse(l.starts_at) + l.duration_min * 60_000).toISOString();
    const clientTz = tz.get(l.family_id) ?? null;
    return {
      id: l.id, subscription_id: l.subscription_id, family_id: l.family_id, teacher_id: l.teacher_id, schedule_id: l.schedule_id, local_date: l.local_date,
      starts_at: l.starts_at, ends_at: ends, duration_min: l.duration_min,
      cairo: localSide(l.starts_at, ends, CAIRO_TZ), client: clientTz ? localSide(l.starts_at, ends, clientTz) : null,
      status: l.status, changed_by_party: l.changed_by_party, rescheduled_to_id: l.rescheduled_to_id, makeup_of_id: l.makeup_of_id, note: l.note,
      updated_at: l.updated_at,
    };
  });
}

async function getSubscriptionScoped(db: D1Database, auth: Authorization, subId: string): Promise<SubscriptionRow> {
  const s = subscriptionScopeWhere(auth);
  const row = await db.prepare(`SELECT * FROM subscriptions WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`).bind(subId, ...s.params).first<SubscriptionRow>();
  if (!row) throw new ApiError('not_found', 'subscription not found');
  return row;
}
async function getLessonScoped(db: D1Database, auth: Authorization, lessonId: string): Promise<LessonRow> {
  const s = lessonScopeWhere(auth);
  const row = await db.prepare(`SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`).bind(lessonId, ...s.params).first<LessonRow>();
  if (!row) throw new ApiError('not_found', 'lesson not found');
  return row;
}

// ---------- القراءة ----------

/** الباقات (المفتاح + المدة)، والأسعار السارية النهارده للي معاه billing.read بس. */
export async function packages(ctx: Ctx) {
  const pk = await listPackages(ctx.db);
  const prices = canSeeMoney(ctx.auth) ? await currentPrices(ctx.db, cairoToday(ctx.now)) : null;
  return {
    packages: pk.map((p) => ({
      id: p.id, key: p.key, lesson_minutes: p.lesson_minutes, lessons_per_week: p.lessons_per_week, active: p.active === 1,
      ...(prices ? { prices: prices.filter((x) => x.package_id === p.id).map((x) => ({ id: x.id, currency: x.currency, amount: x.amount, effective_from: x.effective_from })) } : {}),
    })),
  };
}

export async function getOne(ctx: Ctx, subId: string) {
  const s = await getSubscriptionScoped(ctx.db, ctx.auth, subId);
  return { subscription: await subscriptionView(ctx.db, ctx.auth, s, ctx.now) };
}

/** القائمة جوه النطاق. فلاتر: child_id، family_id، teacher_id، status. */
export async function list(ctx: Ctx, q: Record<string, string | undefined>) {
  const s = subscriptionScopeWhere(ctx.auth);
  const where = ['deleted_at IS NULL', s.sql];
  const params: unknown[] = [...s.params];
  if (q.child_id) (where.push('child_id = ?'), params.push(q.child_id));
  if (q.family_id) (where.push('family_id = ?'), params.push(await canonicalFamilyId(ctx.db, q.family_id)));
  if (q.teacher_id) (where.push('teacher_id = ?'), params.push(q.teacher_id));
  if (q.status) (where.push('status = ?'), params.push(oneOf(q.status, ['active', 'paused', 'stopped'] as const, 'status')));
  const limit = q.limit === undefined ? 100 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > LIST_LIMIT_MAX) fail(`limit must be 1..${LIST_LIMIT_MAX}`);
  const { results } = await ctx.db.prepare(`SELECT * FROM subscriptions WHERE ${where.join(' AND ')} ORDER BY start_date DESC, id LIMIT ?`).bind(...params, limit).all<SubscriptionRow>();
  const out = [];
  for (const r of results) out.push(await subscriptionView(ctx.db, ctx.auth, r, ctx.now));
  return { subscriptions: out };
}

/** الحصص جوه النطاق. فلاتر: subscription_id، teacher_id، status، from/to (تاريخ بتوقيت القاهرة). */
export async function listLessons(ctx: Ctx, q: Record<string, string | undefined>) {
  const s = lessonScopeWhere(ctx.auth);
  const where = ['deleted_at IS NULL', s.sql];
  const params: unknown[] = [...s.params];
  if (q.subscription_id) (where.push('subscription_id = ?'), params.push(q.subscription_id));
  if (q.teacher_id) (where.push('teacher_id = ?'), params.push(q.teacher_id));
  if (q.status) (where.push('status = ?'), params.push(oneOf(q.status, LESSON_STATUS_KEYS, 'status')));
  for (const [k, op] of [['from', '>='], ['to', '<']] as const) {
    const v = q[k];
    if (v === undefined) continue;
    if (!isIsoDate(v)) fail(`${k} must be YYYY-MM-DD (Cairo)`);
    where.push(`starts_at ${op} ?`), params.push(zonedToUtc(v, '00:00', CAIRO_TZ).toISOString());
  }
  const limit = q.limit === undefined ? 100 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > LIST_LIMIT_MAX) fail(`limit must be 1..${LIST_LIMIT_MAX}`);
  const { results } = await ctx.db.prepare(`SELECT * FROM lessons WHERE ${where.join(' AND ')} ORDER BY starts_at, id LIMIT ?`).bind(...params, limit).all<LessonRow>();
  return { lessons: await lessonViews(ctx.db, results) };
}

/** الساعات الشهرية والمضافة والواقفة (subscriptions.aggregate — أرقام مجمعة بس). */
export async function hours(ctx: Ctx, q: Record<string, string | undefined>) {
  if (!q.month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) fail('month must be YYYY-MM (Cairo)');
  return hoursReport(ctx.db, q.month!);
}

// ---------- حد ساعات المدرس ----------

async function warnPercent(db: D1Database) {
  return Math.min(100, await settingNumber(db, CAPACITY_WARN_PERCENT_SETTING, CAPACITY_WARN_PERCENT_DEFAULT));
}
function capacityView(used: number, max: number, warn: number) {
  return { used_minutes: used, max_minutes: max, percent: Math.round((used * 1000) / max) / 10, warn_percent: warn, near_limit: used * 100 >= warn * max, at_limit: used >= max };
}

/** ضغط المدرس (لشاشة الحجز: التحذير قبل ما الحد يتعدى). المدرس (own) ← نفسه بس. */
export async function capacity(ctx: Ctx, q: Record<string, string | undefined>) {
  const teacherId = id(q.teacher_id, 'teacher_id');
  const t = await getTeacher(ctx.db, teacherId);
  if (!t) throw new ApiError('not_found', 'teacher not found');
  if (isTeacherOwn(ctx.auth) && (await teacherIdByUser(ctx.db, me(ctx.auth)!)) !== teacherId) throw new ApiError('not_found', 'teacher not found');
  return { teacher_id: teacherId, ...capacityView(await usedWeeklyMinutes(ctx.db, teacherId), t.max_weekly_minutes, await warnPercent(ctx.db)) };
}

/**
 * تنبيه/منع حد الساعات (CLAUDE.md §٦ teachers + TASKS معيار ٧): بعد الإضافة لو وصل نسبة التحذير (لأول مرة) ← teacher.nearCapacity
 * (tasks بتعمل مهمة واحدة)، ولو عدّى الحد ← ممنوع إلا للإدارة/المالك بسبب مسجل في audit. الدقايق المستخدمة وحد المدرس
 * بيتأكد منهم جوه نفس الـ batch (حجزين متزامنين ميعدّوش الحد).
 */
async function checkCapacity(ctx: Ctx, teacherId: string, addMinutes: number, excludeSubId: string, input: Input) {
  const t = (await getTeacher(ctx.db, teacherId))!;
  const used = await usedWeeklyMinutes(ctx.db, teacherId, excludeSubId);
  const total = used + addMinutes;
  const warn = await warnPercent(ctx.db);
  ctx.tx.assert(USED_WEEKLY_MINUTES_UNCHANGED_SQL, [teacherId, excludeSubId, used]);
  ctx.tx.assert(TEACHER_MAX_UNCHANGED_SQL, [teacherId, t.max_weekly_minutes]);
  let override: string | null = null;
  if (total > t.max_weekly_minutes) {
    const reason = typeof input.capacity_override_reason === 'string' ? input.capacity_override_reason.trim() : '';
    if (!isAdmin(ctx.auth) || !reason) {
      throw new ApiError('conflict', `teacher_at_capacity: ${total}/${t.max_weekly_minutes} weekly minutes; only admin can override with capacity_override_reason`);
    }
    if (reason.length > 300) fail('capacity_override_reason too long (max 300)');
    override = reason;
  }
  const crossed = used * 100 < warn * t.max_weekly_minutes && total * 100 >= warn * t.max_weekly_minutes;
  return { view: capacityView(total, t.max_weekly_minutes, warn), override, crossed, max: t.max_weekly_minutes, total };
}

// ---------- الجدول: التحقق والتضارب ----------

interface SchedIn {
  weekday: number;
  start_local: string;
}
function schedulesInput(v: unknown, perWeek: number): SchedIn[] {
  if (!Array.isArray(v)) fail('schedules must be a list of { weekday, start_local }');
  const list = v as unknown[];
  if (list.length !== perWeek) fail(`schedules must have exactly ${perWeek} entries (lessons_per_week of the package)`);
  return list.map((x, i) => {
    const o = (x ?? {}) as Input;
    if (!Number.isInteger(o.weekday) || (o.weekday as number) < 0 || (o.weekday as number) > 6) fail(`schedules[${i}].weekday must be 0..6 (0 = Sunday)`);
    if (!isLocalTime(o.start_local)) fail(`schedules[${i}].start_local must be HH:MM`);
    return { weekday: o.weekday as number, start_local: o.start_local as string };
  });
}

interface Plan {
  childId: string;
  familyId: string;
  teacherId: string;
  pkg: PackageRow;
  tz: string;
  startDate: string;
  schedules: SchedIn[];
  /** تغيير: الاشتراك القديم (مواعيده بتتشال من الفحص — بيتقفل في نفس الـ batch). */
  replaces?: SubscriptionRow;
}

/**
 * كل الشروط على جدول جديد — قبل الكتابة (409 واضح) وتاني جوه نفس الـ batch (tx.assert):
 * الكارت نهائي ومش disqualified والطفل تابع له · المدرس نشط ومربوط · الجدول جوه إتاحة المدرس في كل فترات التوقيت ·
 * مفيش تضارب مع جداول المدرس ولا جداول الطفل (أي مدرس) في أي فترة · مفيش تضارب مع تجارب أو حصص متأجلة جاية (لكل تاريخ).
 */
async function checkPlan(ctx: Ctx, p: Plan) {
  const { db, tx, now } = ctx;
  const family = await getFamily(db, p.familyId);
  if (!family || family.merged_into_id) throw new ApiError('conflict', 'family was merged; reload');
  if (family.anonymized_at) throw new ApiError('conflict', 'family was anonymized');
  if ((await computeStage(db, p.familyId)).stage_key === 'disqualified') throw new ApiError('conflict', 'family is disqualified');
  tx.assert(CANONICAL_FAMILY_SQL, [p.familyId]);
  tx.assert(CHILD_IN_FAMILY_SQL, [p.childId, p.familyId]);
  tx.assert(NOT_DISQUALIFIED_SQL, [p.familyId]);

  const t = await getTeacher(db, p.teacherId);
  if (!t) throw new ApiError('not_found', 'teacher not found');
  if (!(await db.prepare(BOOKABLE_TEACHER_SQL).bind(t.id).first())) throw new ApiError('conflict', 'teacher is inactive or has no linked active teacher account');
  tx.assert(BOOKABLE_TEACHER_SQL, [t.id]);

  const items: Recurring[] = p.schedules.map((s, i) => ({ ref: `new:${i}`, weekday: s.weekday, start: s.start_local, minutes: p.pkg.lesson_minutes, tz: p.tz }));
  const slotRows = await availabilityOf(db, t.id);
  const slots = slotRows.map((s) => fromRange(s.id, s.weekday, s.start_local, s.end_local, s.tz));
  const excl = p.replaces?.id;
  const [teacherRec, childRec] = await Promise.all([reservingRecurring(db, { teacherId: t.id }, excl), reservingRecurring(db, { childId: p.childId }, excl)]);
  const zones = [p.tz, ...slots.map((s) => s.tz), ...teacherRec.map((r) => r.tz), ...childRec.map((r) => r.tz)];
  const fromDate = new Date(Math.max(now.getTime(), zonedToUtc(p.startDate, '00:00', p.tz).getTime()));
  const regimes = offsetRegimes(zones, fromDate);

  if (selfConflicts(items, regimes).length) throw new ApiError('validation', 'schedule entries overlap each other');
  if (outsideAvailability(items, slots, regimes).length) throw new ApiError('conflict', "schedule is outside the teacher's availability (in at least one DST period of the year)");
  tx.assert(AVAILABILITY_SNAPSHOT_SQL, [t.id, availabilitySnapshot(slotRows)]);
  if (recurringConflicts(items, teacherRec, regimes).length) throw new ApiError('conflict', "schedule overlaps another subscription of this teacher (in at least one DST period of the year)");
  tx.assert(TEACHER_RESERVING_SNAPSHOT_SQL, [t.id, await reservingSnapshotOf(db, { teacherId: t.id })]);
  if (recurringConflicts(items, childRec, regimes).length) throw new ApiError('conflict', "schedule overlaps another subscription of this child");
  tx.assert(CHILD_RESERVING_SNAPSHOT_SQL, [p.childId, await reservingSnapshotOf(db, { childId: p.childId })]);

  // مواعيد محددة جاية (تجارب + حصص متأجلة — المتولدة من جداول اتفحصت فوق): الجدول الجديد لكل تاريخ لوحده.
  const nowIso = now.toISOString();
  const [tTrials, tLessons, cTrials, cLessons] = await Promise.all([
    upcomingBookedTrials(db, t.id, nowIso), upcomingLessons(db, t.id, nowIso), upcomingChildTrials(db, p.childId, nowIso), upcomingChildLessons(db, p.childId, nowIso),
  ]);
  tx.assert(UPCOMING_BOOKED_SNAPSHOT_SQL, [t.id, nowIso, bookedSnapshot(tTrials)]);
  tx.assert(UPCOMING_LESSONS_SNAPSHOT_SQL, [t.id, nowIso, lessonsSnapshot(tLessons)]);
  tx.assert(CHILD_UPCOMING_SNAPSHOT_SQL, [p.childId, nowIso, bookedSnapshot(cTrials)]);
  tx.assert(CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, [p.childId, nowIso, lessonsSnapshot(cLessons)]);
  const oneOffs = [...tTrials, ...cTrials, ...[...tLessons, ...cLessons].filter((l) => !l.schedule_id && l.subscription_id !== excl)];
  for (const o of oneOffs) {
    const os = Date.parse(o.starts_at);
    const oe = os + o.duration_min * 60_000;
    const day = localDate(new Date(os), p.tz);
    for (const d of [addDays(day, -1), day, addDays(day, 1)]) {
      if (d < p.startDate) continue;
      for (const s of p.schedules) {
        if (weekdayOf(d) !== s.weekday) continue;
        const ss = zonedToUtc(d, s.start_local, p.tz).getTime();
        if (ss < oe && os < ss + p.pkg.lesson_minutes * 60_000) throw new ApiError('conflict', 'schedule overlaps an upcoming trial or lesson');
      }
    }
  }
}

function insertSchedules(tx: Tx, subId: string, p: Plan, at: string): ScheduleRow[] {
  return p.schedules.map((s) => {
    const sid = ulid();
    tx.run(
      `INSERT INTO schedules (id, subscription_id, weekday, start_local, tz, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?6)`,
      [sid, subId, s.weekday, s.start_local, p.tz, at, tx.actor],
      { entity: 'schedules', entityId: sid, action: 'create', after: { subscription_id: subId, weekday: s.weekday, start_local: s.start_local, tz: p.tz } },
    );
    return { id: sid, subscription_id: subId, weekday: s.weekday, start_local: s.start_local, tz: p.tz };
  });
}

// ---------- توليد الحصص ----------

export async function horizonDays(db: D1Database) {
  return Math.min(60, await settingNumber(db, LESSON_HORIZON_DAYS_SETTING, LESSON_HORIZON_DAYS_DEFAULT));
}

interface GenSub {
  id: string;
  family_id: string;
  child_id: string;
  teacher_id: string;
  status: SubscriptionRow['status'];
  start_date: string;
  end_date: string | null;
  pause_return_date: string | null;
  lessons_generated_until: string | null;
  schedule_tz: string;
}

/**
 * الحصص لأسبوعين قدام (بتوقيت الجدول) — مرة واحدة بس لكل (جدول، تاريخ): الموجودة بتتخطى، وUNIQUE في الـ DB آخر خط.
 * `check`: فحص «مشغول» لكل حصة (الصفوف الموجودة بس — الجداول نفسها اتفحصت وقت الاشتراك) والمتضاربة بتتخطى.
 * بيرجع اللي اتعمل + التاريخ الجديد لـ lessons_generated_until (أو null لو مفيش تغيير).
 */
async function generate(db: D1Database, tx: HandlerTx, s: GenSub, scheds: readonly ScheduleRow[], minutes: number, now: Date, horizon: number, check: boolean) {
  const tz = s.schedule_tz;
  const today = localDate(now, tz);
  const end = addDays(today, horizon - 1);
  let from = today > s.start_date ? today : s.start_date;
  if (s.lessons_generated_until && addDays(s.lessons_generated_until, 1) > from) from = addDays(s.lessons_generated_until, 1);
  if (s.status === 'paused' && s.pause_return_date && s.pause_return_date > from) from = s.pause_return_date;
  let last = end;
  if (s.end_date && addDays(s.end_date, -1) < last) last = addDays(s.end_date, -1);
  let created = 0;
  let skipped = 0;
  if (from <= last) {
    const { results } = await db
      .prepare('SELECT schedule_id, local_date FROM lessons WHERE subscription_id = ?1 AND schedule_id IS NOT NULL AND deleted_at IS NULL AND local_date >= ?2')
      .bind(s.id, from)
      .all<{ schedule_id: string; local_date: string }>();
    const exists = new Set(results.map((r) => `${r.schedule_id}|${r.local_date}`));
    const at = now.toISOString();
    for (let d = from; d <= last; d = addDays(d, 1)) {
      for (const sc of scheds) {
        if (weekdayOf(d) !== sc.weekday || exists.has(`${sc.id}|${d}`)) continue;
        const st = zonedToUtc(d, sc.start_local, sc.tz);
        if (st.getTime() <= now.getTime()) continue;
        const en = new Date(st.getTime() + minutes * 60_000);
        if (check) {
          const free = (await isFree(db, { teacherId: s.teacher_id }, st, en, { projected: false })) && (await isFree(db, { childId: s.child_id }, st, en, { projected: false }));
          if (!free) {
            skipped++;
            continue;
          }
          assertFreeAtCommit(tx, { teacherId: s.teacher_id }, st, en);
          assertFreeAtCommit(tx, { childId: s.child_id }, st, en);
        }
        const lid = ulid();
        tx.run(
          `INSERT INTO lessons (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, status, created_at, created_by, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'scheduled', ?9, ?10, ?9)`,
          [lid, s.id, s.family_id, sc.id, d, s.teacher_id, st.toISOString(), minutes, at, tx.actor],
          { entity: 'lessons', entityId: lid, action: 'generate', after: { subscription_id: s.id, schedule_id: sc.id, local_date: d, starts_at: st.toISOString() } },
        );
        created++;
      }
    }
  }
  const until = s.lessons_generated_until && s.lessons_generated_until > end ? s.lessons_generated_until : end;
  return { created, skipped, until: until !== s.lessons_generated_until ? until : null };
}

/** الحصص المجدولة الجاية بتتشال (بعلامة) — الإيقاف، والإيقاف المؤقت، والتغيير. `generatedOnly`: المتأجلة (حصص محددة) بتفضل. */
function dropFutureLessons(tx: Tx, subId: string, now: Date, reason: string, opts: { generatedOnly?: boolean; beforeIso?: string } = {}) {
  const at = now.toISOString();
  const extra = opts.generatedOnly ? 'AND schedule_id IS NOT NULL' : opts.beforeIso ? 'AND (schedule_id IS NOT NULL OR starts_at < ?3)' : '';
  tx.run(
    `UPDATE lessons SET deleted_at = ?2, updated_at = ?2 WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2 ${extra}`,
    opts.beforeIso && !opts.generatedOnly ? [subId, at, opts.beforeIso] : [subId, at],
    { entity: 'lessons', entityId: subId, action: 'drop_future', after: { subscription_id: subId, reason } },
  );
}

// ---------- الكتابة: الاشتراك ----------

async function insertSubscription(ctx: Ctx, p: Plan, money: { priceId: string | null; amount: number; currency: string }, input: Input) {
  const { db, tx, now } = ctx;
  const cap = await checkCapacity(ctx, p.teacherId, p.pkg.lesson_minutes * p.schedules.length, p.replaces?.id ?? '', input);
  const subId = ulid();
  const at = now.toISOString();
  const horizon = await horizonDays(db);
  const sub: GenSub = {
    id: subId, family_id: p.familyId, child_id: p.childId, teacher_id: p.teacherId, status: 'active', start_date: p.startDate, end_date: null,
    pause_return_date: null, lessons_generated_until: null, schedule_tz: p.tz,
  };
  const until = addDays(localDate(now, p.tz), horizon - 1);
  const row = {
    child_id: p.childId, family_id: p.familyId, teacher_id: p.teacherId, package_id: p.pkg.id, price_list_id: money.priceId, agreed_amount: money.amount,
    currency: money.currency, source: 'manual', status: 'active', start_date: p.startDate, schedule_tz: p.tz, replaces_subscription_id: p.replaces?.id ?? null,
  };
  tx.run(
    `INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, price_list_id, agreed_amount, currency, source, status, start_date,
       replaces_subscription_id, schedule_tz, lessons_generated_until, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'manual', 'active', ?9, ?10, ?11, ?12, ?13, ?14, ?13)`,
    [subId, p.childId, p.familyId, p.teacherId, p.pkg.id, money.priceId, money.amount, money.currency, p.startDate, row.replaces_subscription_id, p.tz, until, at, tx.actor],
    { entity: 'subscriptions', entityId: subId, action: 'create', after: { ...row, capacity_override_reason: cap.override } },
  );
  const inserted = insertSchedules(tx, subId, p, at);
  // التوليد الأول في نفس الطلب (الجدول اتفحص فوق — مفيش فحص لكل حصة).
  await generate(db, tx, sub, inserted, p.pkg.lesson_minutes, now, horizon, false);
  if (cap.crossed) tx.emit('teacher.nearCapacity', { teacherId: p.teacherId, usedMinutes: cap.total, maxMinutes: cap.max });
  return { subId, capacity: cap.view };
}

/**
 * اشتراك جديد لطفل: الباقة + المدرس + الجدول + العملة + تاريخ البداية. السعر بيتنسخ من price_list (الساري يوم البداية)
 * في agreed_amount — تغيير القائمة بعد كده مبيغيرش الاشتراك (Snapshot — CLAUDE.md §٦). مفيش سعر في القائمة ← 409.
 */
export async function create(ctx: Ctx, input: Input) {
  const { db, tx, now } = ctx;
  const child = await getChildRef(db, id(input.child_id, 'child_id'));
  if (!child) throw new ApiError('not_found', 'child not found');
  const familyId = await canonicalFamilyId(db, child.family_id);
  if (familyId !== child.family_id) throw new ApiError('conflict', 'family is being merged; retry');
  const family = await getFamily(db, familyId);
  if (!family) throw new ApiError('not_found', 'family not found');
  const pkg = await getPackage(db, id(input.package_id, 'package_id'));
  if (!pkg || pkg.active !== 1) throw new ApiError('not_found', 'package not found');
  const currency = oneOf(input.currency, CURRENCIES, 'currency');
  const startDate = input.start_date === undefined ? cairoToday(now) : (isIsoDate(input.start_date) ? (input.start_date as string) : fail('start_date must be YYYY-MM-DD'));
  if (startDate < cairoToday(now)) fail('start_date cannot be in the past');
  const tzIn = input.tz === undefined ? family.timezone ?? CAIRO_TZ : input.tz;
  if (!isIanaZone(tzIn)) fail('tz must be an IANA zone');
  const p: Plan = {
    childId: child.id, familyId, teacherId: id(input.teacher_id, 'teacher_id'), pkg, tz: canonicalZone(tzIn as string), startDate,
    schedules: schedulesInput(input.schedules, pkg.lessons_per_week),
  };
  const price = await currentPrice(db, pkg.id, currency, startDate);
  if (!price) throw new ApiError('conflict', `no price in price_list for ${pkg.key} in ${currency}`);
  tx.assert(PRICE_CURRENT_SQL, [price.id, pkg.id, currency, startDate, price.amount]);
  await checkPlan(ctx, p);
  const { subId, capacity: cap } = await insertSubscription(ctx, p, { priceId: price.id, amount: price.amount, currency }, input);
  tx.emit('subscription.created', { subscriptionId: subId, familyId, childId: child.id });
  await commit(tx);
  return { ...(await getOne({ ...ctx, auth: { ...ctx.auth, scope: 'all' } }, subId)), capacity: cap };
}

async function loadSub(ctx: Ctx, subId: string, input: Input, allowed: readonly SubscriptionRow['status'][]) {
  const s = await getSubscriptionScoped(ctx.db, ctx.auth, subId);
  const exp = expected(input.expected_updated_at);
  if (exp !== s.updated_at) throw new ApiError('conflict', 'subscription changed since you loaded it; reload');
  if (!allowed.includes(s.status)) throw new ApiError('conflict', `not allowed on a "${s.status}" subscription`);
  ctx.tx.expect('subscriptions', s.id, exp);
  ctx.tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [s.id, s.status, exp]);
  return { s, exp, at: ctx.now.toISOString() };
}

/**
 * تغيير الباقة أو المدرس أو الجدول = سطر جديد بيقفل القديم (end_date + `changed`) ويشاور عليه (replaces_subscription_id).
 * من النهارده (أو من بداية القديم لو لسه مبدأش). الباقة نفسها ← نفس السعر المتفق عليه (snapshot القديم)؛ باقة تانية ← السعر الساري.
 * حصص القديم المتولدة الجاية بتتشال، والجديد بيتولدله من دلوقتي.
 */
export async function change(ctx: Ctx, subId: string, input: Input) {
  const { db, tx, now } = ctx;
  const { s: old, exp, at } = await loadSub(ctx, subId, input, ['active']);
  const familyId = await canonicalFamilyId(db, old.family_id);
  if (familyId !== old.family_id) throw new ApiError('conflict', 'family is being merged; retry');
  const pkg = has(input, 'package_id') ? await getPackage(db, id(input.package_id, 'package_id')) : await getPackage(db, old.package_id);
  if (!pkg || (pkg.id !== old.package_id && pkg.active !== 1)) throw new ApiError('not_found', 'package not found');
  const teacherId = has(input, 'teacher_id') ? id(input.teacher_id, 'teacher_id') : old.teacher_id;
  const tzIn = has(input, 'tz') ? input.tz : old.schedule_tz;
  if (!isIanaZone(tzIn)) fail('tz must be an IANA zone');
  const oldScheds = await schedulesOf(db, old.id);
  const schedules = has(input, 'schedules')
    ? schedulesInput(input.schedules, pkg.lessons_per_week)
    : pkg.lessons_per_week === oldScheds.length ? oldScheds.map((x) => ({ weekday: x.weekday, start_local: x.start_local })) : fail(`schedules required (${pkg.lessons_per_week} entries for the new package)`);
  const tz = canonicalZone(tzIn as string);
  const same = pkg.id === old.package_id && teacherId === old.teacher_id && tz === old.schedule_tz
    && JSON.stringify(schedules) === JSON.stringify(oldScheds.map((x) => ({ weekday: x.weekday, start_local: x.start_local })));
  if (same) fail('nothing to change (package_id, teacher_id, schedules or tz)');
  const today = cairoToday(now);
  const effective = old.start_date > today ? old.start_date : today;
  const p: Plan = { childId: old.child_id, familyId, teacherId, pkg, tz, startDate: effective, schedules, replaces: old };
  let money: { priceId: string | null; amount: number; currency: string };
  if (pkg.id === old.package_id) money = { priceId: old.price_list_id, amount: old.agreed_amount, currency: old.currency };
  else {
    const price = await currentPrice(db, pkg.id, old.currency, effective);
    if (!price) throw new ApiError('conflict', `no price in price_list for ${pkg.key} in ${old.currency}`);
    tx.assert(PRICE_CURRENT_SQL, [price.id, pkg.id, old.currency, effective, price.amount]);
    money = { priceId: price.id, amount: price.amount, currency: old.currency };
  }
  await checkPlan(ctx, p);
  tx.run(
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [old.id, at, exp, SYSTEM_STOP_REASON, effective],
    { entity: 'subscriptions', entityId: old.id, action: 'change_close', before: { status: old.status }, after: { status: 'stopped', stop_reason_key: SYSTEM_STOP_REASON, end_date: effective } },
  );
  dropFutureLessons(tx, old.id, now, 'subscription_changed', { generatedOnly: true });
  const { subId: newId, capacity: cap } = await insertSubscription(ctx, p, money, input);
  tx.emit('subscription.changed', { subscriptionId: newId, familyId, replacesSubscriptionId: old.id });
  await commit(tx);
  return { ...(await getOne({ ...ctx, auth: { ...ctx.auth, scope: 'all' } }, newId)), capacity: cap };
}

/**
 * إيقاف مؤقت بتاريخ رجوع (إجباري، بعد النهارده). الحصص المتولدة الجاية + أي حصة قبل الرجوع بتتشال، والمواعيد من تاريخ
 * الرجوع بتفضل محجوزة للمدرس. الرجوع: تلقائي الصبح يوم الرجوع (Cron اليومي) أو يدوي بدري (resume).
 */
export async function pause(ctx: Ctx, subId: string, input: Input) {
  const today = cairoToday(ctx.now);
  const ret = isIsoDate(input.return_date) ? (input.return_date as string) : fail('return_date required (YYYY-MM-DD)');
  if (ret <= today) fail('return_date must be after today');
  if (ret > addDays(today, 366)) fail('return_date must be within a year');
  const { s, exp, at } = await loadSub(ctx, subId, input, ['active']);
  const until = addDays(localDate(ctx.now, s.schedule_tz), -1);
  ctx.tx.run(
    `UPDATE subscriptions SET status = 'paused', paused_at = ?2, pause_return_date = ?4, lessons_generated_until = ?5, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, ret, s.lessons_generated_until && s.lessons_generated_until < until ? s.lessons_generated_until : until],
    { entity: 'subscriptions', entityId: s.id, action: 'pause', before: { status: s.status }, after: { status: 'paused', pause_return_date: ret } },
  );
  dropFutureLessons(ctx.tx, s.id, ctx.now, 'subscription_paused', { beforeIso: zonedToUtc(ret, '00:00', s.schedule_tz).toISOString() });
  ctx.tx.emit('subscription.paused', { subscriptionId: s.id, familyId: s.family_id, returnDate: ret });
  await commit(ctx.tx);
  return getOne(ctx, s.id);
}

/** رجوع بدري (يدوي): الحصص من دلوقتي بتتولد تاني — اللي وقتها اتحجز في فترة الإيقاف بتتخطى (`skipped_conflicts`). */
export async function resume(ctx: Ctx, subId: string, input: Input) {
  const { db, tx, now } = ctx;
  const { s, exp, at } = await loadSub(ctx, subId, input, ['paused']);
  const pkg = (await getPackage(db, s.package_id))!;
  const horizon = await horizonDays(db);
  const g = await generate(db, tx, { ...s, status: 'active', pause_return_date: null }, await schedulesOf(db, s.id), pkg.lesson_minutes, now, horizon, true);
  tx.run(
    `UPDATE subscriptions SET status = 'active', paused_at = NULL, pause_return_date = NULL, lessons_generated_until = COALESCE(?4, lessons_generated_until), updated_at = ?2
     WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, g.until],
    { entity: 'subscriptions', entityId: s.id, action: 'resume', before: { status: 'paused', pause_return_date: s.pause_return_date }, after: { status: 'active' } },
  );
  tx.emit('subscription.resumed', { subscriptionId: s.id, familyId: s.family_id });
  await commit(tx);
  return { ...(await getOne(ctx, s.id)), skipped_conflicts: g.skipped };
}

/** إيقاف بسبب إجباري (مفتاح من STOP_REASON_KEYS — `changed` للنظام بس). من النهارده، والحصص الجاية بتتشال. */
export async function stop(ctx: Ctx, subId: string, input: Input) {
  const reason = oneOf(input.stop_reason_key, STOP_REASON_KEYS.filter((k) => k !== SYSTEM_STOP_REASON), 'stop_reason_key');
  const { s, exp, at } = await loadSub(ctx, subId, input, ['active', 'paused']);
  const today = cairoToday(ctx.now);
  const end = s.start_date > today ? s.start_date : today;
  ctx.tx.run(
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, pause_return_date = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, reason, end],
    { entity: 'subscriptions', entityId: s.id, action: 'stop', before: { status: s.status }, after: { status: 'stopped', stop_reason_key: reason, end_date: end } },
  );
  dropFutureLessons(ctx.tx, s.id, ctx.now, 'subscription_stopped');
  ctx.tx.emit('subscription.stopped', { subscriptionId: s.id, familyId: s.family_id, stopReasonKey: reason });
  await commit(ctx.tx);
  return getOne(ctx, s.id);
}

// ---------- الكتابة: الحصة ----------

async function loadLesson(ctx: Ctx, lessonId: string, input: Input) {
  const l = await getLessonScoped(ctx.db, ctx.auth, lessonId);
  const exp = expected(input.expected_updated_at);
  if (exp !== l.updated_at) throw new ApiError('conflict', 'lesson changed since you loaded it; reload');
  if (l.status !== 'scheduled') throw new ApiError('conflict', `not allowed on a "${l.status}" lesson`);
  ctx.tx.expect('lessons', l.id, exp);
  ctx.tx.assert(LESSON_UNCHANGED_SQL, [l.id, l.status, exp]);
  return { l, exp, at: ctx.now.toISOString() };
}

/** الحضور على الحصة نفسها (مفيش جدول attendance): اتعملت / الطالب غاب / المدرس غاب — بعد بداية الحصة بس. */
export async function attendance(ctx: Ctx, lessonId: string, input: Input) {
  const status = oneOf(input.status, ['held', 'student_absent', 'teacher_absent'] as const, 'status');
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (Date.parse(l.starts_at) > ctx.now.getTime()) throw new ApiError('conflict', 'lesson has not started yet');
  if (isTeacherOwn(ctx.auth)) {
    // المدرس بيسجل حضور حصصه هو بس، والملف نشط ولسه مربوط بحسابه وقت الـ commit.
    const t = await getTeacher(ctx.db, l.teacher_id);
    if (!t || t.active !== 1) throw new ApiError('forbidden', 'teacher profile is inactive');
    ctx.tx.assert(OWN_ACTIVE_TEACHER_SQL, [l.teacher_id, me(ctx.auth)]);
  }
  ctx.tx.run(`UPDATE lessons SET status = ?4, note = COALESCE(?5, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, status, n], {
    entity: 'lessons', entityId: l.id, action: 'attendance', before: { status: l.status }, after: { status, note: n },
  });
  if (status === 'held') ctx.tx.emit('lesson.held', { lessonId: l.id, subscriptionId: l.subscription_id, teacherId: l.teacher_id });
  else ctx.tx.emit('lesson.absent', { lessonId: l.id, subscriptionId: l.subscription_id, party: status === 'student_absent' ? 'student' : 'teacher' });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** الميعاد ده جوه إتاحة المدرس (لكل تاريخ لوحده) + الفترات متغيرتش لحد الـ commit. */
async function assertInAvailability(ctx: Ctx, teacherId: string, start: Date, end: Date) {
  const rows = await availabilityOf(ctx.db, teacherId);
  const tz = rows[0]?.tz ?? CAIRO_TZ;
  const occ = expandAvailability(rows, addDays(localDate(start, tz), -1), 3, null);
  const hit = occ.find((o) => Date.parse(o.starts_at) <= start.getTime() && Date.parse(o.ends_at) >= end.getTime());
  if (!hit) throw new ApiError('conflict', "outside the teacher's availability");
  const byId = new Map(rows.map((s) => [s.id, s]));
  for (const sid of hit.slot_ids) ctx.tx.assert(SLOT_UNCHANGED_SQL, [sid, teacherId, byId.get(sid)!.updated_at]);
}

async function assertBookable(ctx: Ctx, teacherId: string) {
  const t = await getTeacher(ctx.db, teacherId);
  if (!t) throw new ApiError('not_found', 'teacher not found');
  if (!(await ctx.db.prepare(BOOKABLE_TEACHER_SQL).bind(teacherId).first())) throw new ApiError('conflict', 'teacher is inactive or has no linked active teacher account');
  ctx.tx.assert(BOOKABLE_TEACHER_SQL, [teacherId]);
}

/** مدرس بديل للحصة دي بس (teacher_id = اللي هيدّيها فعلًا). البديل نشط، الميعاد جوه إتاحته، وفاضي. */
export async function substitute(ctx: Ctx, lessonId: string, input: Input) {
  const teacherId = id(input.teacher_id, 'teacher_id');
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (teacherId === l.teacher_id) fail('teacher_id is already the lesson teacher');
  const start = new Date(l.starts_at);
  if (start.getTime() <= ctx.now.getTime()) throw new ApiError('conflict', 'lesson already started');
  const end = new Date(start.getTime() + l.duration_min * 60_000);
  await assertBookable(ctx, teacherId);
  await assertInAvailability(ctx, teacherId, start, end);
  await assertTeacherFree(ctx.db, ctx.tx, teacherId, start, end, { source: 'lessons', id: l.id });
  ctx.tx.run(`UPDATE lessons SET teacher_id = ?4, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, teacherId], {
    entity: 'lessons', entityId: l.id, action: 'substitute', before: { teacher_id: l.teacher_id }, after: { teacher_id: teacherId },
  });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** إلغاء الحصة — `changed_by_party` إجباري (family/teacher/academy): «غيّر مواعيده كتير» بيعد الأسرة بس. */
export async function cancelLesson(ctx: Ctx, lessonId: string, input: Input) {
  const by = party(input.changed_by_party);
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  ctx.tx.run(`UPDATE lessons SET status = 'cancelled', changed_by_party = ?4, note = COALESCE(?5, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, by, n], {
    entity: 'lessons', entityId: l.id, action: 'cancel', before: { status: l.status }, after: { status: 'cancelled', changed_by_party: by, note: n },
  });
  ctx.tx.emit('lesson.cancelled', { lessonId: l.id, subscriptionId: l.subscription_id, changedByParty: by });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/**
 * تأجيل الحصة لميعاد تاني (حصة جديدة بتشاور عليها القديمة: rescheduled_to_id). `changed_by_party` إجباري.
 * الميعاد الجديد: في المستقبل، جوه إتاحة المدرس، والمدرس والطفل فاضيين (الواجهة المشتركة — في الاتجاهين مع التجارب).
 */
export async function rescheduleLesson(ctx: Ctx, lessonId: string, input: Input) {
  const by = party(input.changed_by_party);
  const start = utcInstant(input.starts_at, 'starts_at');
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (start.getTime() <= ctx.now.getTime()) fail('starts_at must be in the future');
  const sub = (await ctx.db.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(l.subscription_id).first<SubscriptionRow>())!;
  if (sub.status === 'stopped') throw new ApiError('conflict', 'subscription is stopped');
  const familyId = await canonicalFamilyId(ctx.db, l.family_id);
  if (familyId !== l.family_id) throw new ApiError('conflict', 'family is being merged; retry');
  ctx.tx.assert(CANONICAL_FAMILY_SQL, [familyId]);
  const teacherId = has(input, 'teacher_id') ? id(input.teacher_id, 'teacher_id') : l.teacher_id;
  const end = new Date(start.getTime() + l.duration_min * 60_000);
  await assertBookable(ctx, teacherId);
  await assertInAvailability(ctx, teacherId, start, end);
  await assertTeacherFree(ctx.db, ctx.tx, teacherId, start, end, { source: 'lessons', id: l.id });
  await assertChildFree(ctx.db, ctx.tx, sub.child_id, start, end, { source: 'lessons', id: l.id });
  const newId = ulid();
  ctx.tx.run(
    `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'scheduled', ?7, ?8, ?7)`,
    [newId, l.subscription_id, familyId, teacherId, start.toISOString(), l.duration_min, at, ctx.tx.actor],
    { entity: 'lessons', entityId: newId, action: 'create', after: { subscription_id: l.subscription_id, teacher_id: teacherId, starts_at: start.toISOString(), rescheduled_from: l.id } },
  );
  ctx.tx.run(
    `UPDATE lessons SET status = 'rescheduled', changed_by_party = ?4, rescheduled_to_id = ?5, note = COALESCE(?6, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [l.id, at, exp, by, newId, n],
    { entity: 'lessons', entityId: l.id, action: 'reschedule', before: { status: l.status }, after: { status: 'rescheduled', changed_by_party: by, rescheduled_to_id: newId, note: n } },
  );
  ctx.tx.emit('lesson.rescheduled', { lessonId: l.id, subscriptionId: l.subscription_id, rescheduledToId: newId, changedByParty: by });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(newId).first<LessonRow>())!]))[0] };
}

// ---------- الـ Cron والـ job ----------

/** دفعة توليد (job): اشتراكات حصصها متولدة لأقل من الأفق، بالترتيب بعد الـ cursor. فحص «مشغول» لكل حصة + tx.assert. */
export async function generateBatch(db: D1Database, tx: HandlerTx, cursor: string | null, now: Date, limit: number) {
  const horizon = await horizonDays(db);
  const until = addDays(cairoToday(now), horizon - 1);
  const rows = await subscriptionsNeedingLessons(db, until, cursor ?? '', limit);
  let created = 0;
  for (const s of rows) {
    const pkg = (await getPackage(db, s.package_id))!;
    const g = await generate(db, tx, s, await schedulesOf(db, s.id), pkg.lesson_minutes, now, horizon, true);
    created += g.created;
    if (g.until === null) continue;
    // cache التوليد (زي stage_cached_at): مبيغيرش updated_at عشان ميكسرش تعديل حد فاتح الاشتراك، بس الحالة لازم متتغيرش.
    tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [s.id, s.status, s.updated_at]);
    tx.run(`UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1 AND updated_at = ?3`, [s.id, g.until, s.updated_at], {
      entity: 'subscriptions', entityId: s.id, action: 'generate_lessons', after: { lessons_generated_until: g.until, created: g.created, skipped: g.skipped },
    });
  }
  return { cursor: rows.length ? rows[rows.length - 1]!.id : cursor, done: rows.length < limit, processed: created };
}

/** الرجوع التلقائي من الإيقاف المؤقت يوم الرجوع (بتوقيت القاهرة) — صفحة محدودة، والـ job بيولّد الحصص بعدها. */
export async function autoResume(db: D1Database, tx: HandlerTx, today: string, now: Date, limit = 100) {
  const { results } = await db
    .prepare(`SELECT id, family_id, updated_at, pause_return_date FROM subscriptions WHERE status = 'paused' AND deleted_at IS NULL AND pause_return_date <= ?1 ORDER BY id LIMIT ?2`)
    .bind(today, limit)
    .all<{ id: string; family_id: string; updated_at: string; pause_return_date: string }>();
  const at = now.toISOString();
  for (const r of results) {
    tx.expect('subscriptions', r.id, r.updated_at);
    tx.run(`UPDATE subscriptions SET status = 'active', paused_at = NULL, pause_return_date = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3 AND status = 'paused'`, [r.id, at, r.updated_at], {
      entity: 'subscriptions', entityId: r.id, action: 'resume', before: { status: 'paused', pause_return_date: r.pause_return_date }, after: { status: 'active', auto: true },
    });
    tx.emit('subscription.resumed', { subscriptionId: r.id, familyId: r.family_id });
  }
  return results.length;
}
