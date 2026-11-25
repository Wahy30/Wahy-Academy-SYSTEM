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
import { exactConflicts, fromRange, occurrencesIn, offsetRegimes, outsideAvailability, recurringConflicts, selfConflicts, transitionWindows, type DatedRecurring } from '../../shared/recurring';
import { assertChildFree, assertFreeAtCommit, assertTeacherFree, busyFor } from '../../worker/teacher-busy';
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
  CAPACITY_OVERRIDE_KEYS, CAPACITY_WARN_PERCENT_DEFAULT, CAPACITY_WARN_PERCENT_SETTING, CHANGED_BY_PARTY_KEYS, CONFLICT_RESOLVE_ACTIONS, LESSON_HORIZON_DAYS_DEFAULT,
  LESSON_HORIZON_DAYS_SETTING, LESSON_STATUS_KEYS, LIST_LIMIT_MAX, NOTE_MAX, STOP_REASON_KEYS, SYSTEM_STOP_REASON, SYSTEM_STOP_REASONS, type ChangedByParty, type ConflictReason,
} from './keys';
import {
  CHILD_RESERVING_SNAPSHOT_SQL, CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, CONFLICT_OPEN_SQL, currentPrice, currentPrices, getConflict, getPackage, hoursReport, lessonScopeWhere,
  lessonsSnapshot, LESSON_UNCHANGED_SQL, listPackages, openConflictsOf, OPEN_CONFLICTS_SNAPSHOT_SQL, PRICE_CURRENT_SQL, reservingRecurring, schedulesOf,
  subscriptionScopeWhere, type ConflictRow,
  SUBSCRIPTION_UNCHANGED_SQL, subscriptionsNeedingLessons, TEACHER_RESERVING_SNAPSHOT_SQL, upcomingChildLessons, upcomingLessons, UPCOMING_LESSONS_SNAPSHOT_SQL,
  usedWeeklyMinutes, USED_WEEKLY_MINUTES_UNCHANGED_SQL, type LessonRow, type PackageRow, type ScheduleRow, type SubscriptionRow,
} from './queries';
import { assertPauseSnapshot, endPauseHold, pauseDates, pausePolicy } from './pause-policy';
import { pauseHoldCandidates } from './queries';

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
  if (t.length > NOTE_MAX) fail(`note too long (max ${NOTE_MAX})`);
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
    if (/UNIQUE constraint failed: lesson_conflicts\./i.test(msg)) throw new ApiError('conflict', 'conflicts changed at the same time; retry');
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

/** L-05: ملاحظات الإيقاف (نص حر شخصي) للإدارة والتنسيق بس (subscriptions.write على الكل) — المدرس والمبيعات والتسويق لأ. */
const canSeeNotes = (auth: Authorization) =>
  auth.principal.kind === 'user' ? scopeFor(auth.principal.role, 'subscriptions.write') === 'all' : auth.principal.scopes.includes('subscriptions.write');

/** L-03: الباقات والجداول لكل القائمة بقراية واحدة (batch) بدل اتنين لكل اشتراك. */
async function subscriptionViews(db: D1Database, auth: Authorization, rows: readonly SubscriptionRow[], now: Date) {
  if (!rows.length) return [];
  const [pk, sc] = await db.batch([
    db.prepare('SELECT id, key, lesson_minutes, lessons_per_week, active FROM packages WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...new Set(rows.map((r) => r.package_id))])),
    db.prepare(`SELECT id, subscription_id, weekday, start_local, tz FROM schedules WHERE subscription_id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL
      ORDER BY weekday, start_local, id`).bind(JSON.stringify(rows.map((r) => r.id))),
  ]);
  const pkgs = new Map((pk!.results as PackageRow[]).map((p) => [p.id, p]));
  const scheds = new Map<string, ScheduleRow[]>();
  for (const r of sc!.results as ScheduleRow[]) scheds.set(r.subscription_id, [...(scheds.get(r.subscription_id) ?? []), r]);
  return rows.map((r) => subscriptionView(auth, r, pkgs.get(r.package_id) ?? null, scheds.get(r.id) ?? [], now));
}

function subscriptionView(auth: Authorization, s: SubscriptionRow, pkg: PackageRow | null, schedules: readonly ScheduleRow[], now: Date) {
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
    pause_reservation_state: s.status === 'paused' ? (s.pause_released_on ? 'released' : 'held') : null,
    pause_hold_until: s.pause_hold_until,
    pause_warning_on: s.pause_warning_on,
    pause_released_on: s.pause_released_on,
    stop_reason_key: s.stop_reason_key,
    ...(canSeeNotes(auth) ? { stop_note: s.stop_note, pause_note: s.pause_note } : {}),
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
  return { subscription: (await subscriptionViews(ctx.db, ctx.auth, [s], ctx.now))[0]! };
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
  if (q.pause_reservation_state) {
    const state = oneOf(q.pause_reservation_state, ['held', 'released'] as const, 'pause_reservation_state');
    where.push("status = 'paused'", state === 'held' ? 'pause_released_on IS NULL' : 'pause_released_on IS NOT NULL');
  }
  const limit = q.limit === undefined ? 100 : Number(q.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > LIST_LIMIT_MAX) fail(`limit must be 1..${LIST_LIMIT_MAX}`);
  const { results } = await ctx.db.prepare(`SELECT * FROM subscriptions WHERE ${where.join(' AND ')} ORDER BY start_date DESC, id LIMIT ?`).bind(...params, limit).all<SubscriptionRow>();
  return { subscriptions: await subscriptionViews(ctx.db, ctx.auth, results, ctx.now) };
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
 * تنبيه/منع حد الساعات (CLAUDE.md §٦ teachers + TASKS معيار ٧):
 * - الحدث teacher.nearCapacity بيطلع بس وقت **العبور** (قبل الكتابة تحت نسبة التحذير وبعدها فوقها — M-05/(٦)): التحذير
 *   مبيتكررش غير لما الاستهلاك ينزل تحت النسبة ويرجع يعدّيها. القبل والبعد بيتأكد منهم جوه نفس الـ batch.
 * - عدّى الحد ← ممنوع إلا للإدارة/المالك بمفتاح سبب ثابت (L-02 — مفيش نص حر في audit).
 * `replacing`: الاشتراك اللي بيتقفل في نفس الـ batch (التغيير) — بيتشال من «بعد» بس لو على نفس المدرس.
 */
async function checkCapacity(ctx: Ctx, teacherId: string, addMinutes: number, replacing: string, input: Input) {
  const t = (await getTeacher(ctx.db, teacherId))!;
  const [before, used] = await Promise.all([usedWeeklyMinutes(ctx.db, teacherId, ''), usedWeeklyMinutes(ctx.db, teacherId, replacing)]);
  const total = used + addMinutes;
  const warn = await warnPercent(ctx.db);
  ctx.tx.assert(USED_WEEKLY_MINUTES_UNCHANGED_SQL, [teacherId, '', before]);
  ctx.tx.assert(USED_WEEKLY_MINUTES_UNCHANGED_SQL, [teacherId, replacing, used]);
  ctx.tx.assert(TEACHER_MAX_UNCHANGED_SQL, [teacherId, t.max_weekly_minutes]);
  let override: string | null = null;
  if (total > t.max_weekly_minutes && total > before) {
    if (!isAdmin(ctx.auth) || input.capacity_override_reason_key === undefined) {
      throw new ApiError('conflict', `teacher_at_capacity: ${total}/${t.max_weekly_minutes} weekly minutes; only admin can override with capacity_override_reason_key`);
    }
    override = oneOf(input.capacity_override_reason_key, CAPACITY_OVERRIDE_KEYS, 'capacity_override_reason_key');
  }
  const crossed = before * 100 < warn * t.max_weekly_minutes && total * 100 >= warn * t.max_weekly_minutes;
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

  const items: DatedRecurring[] = p.schedules.map((s, i) => ({
    ref: `new:${i}`, weekday: s.weekday, start: s.start_local, minutes: p.pkg.lesson_minutes, tz: p.tz, reserved: (d: string) => d >= p.startDate,
  }));
  const slotRows = await availabilityOf(db, t.id);
  const slots = slotRows.map((s) => fromRange(s.id, s.weekday, s.start_local, s.end_local, s.tz));
  const excl = p.replaces?.id;
  // H-01: اللقطة من نفس الصفوف اللي اتفحصت (مش query تاني).
  const [teacherRec, childRec] = await Promise.all([reservingRecurring(db, { teacherId: t.id }, excl), reservingRecurring(db, { childId: p.childId }, excl)]);
  tx.assert(AVAILABILITY_SNAPSHOT_SQL, [t.id, availabilitySnapshot(slotRows)]);
  tx.assert(TEACHER_RESERVING_SNAPSHOT_SQL, [t.id, teacherRec.snapshot]);
  tx.assert(CHILD_RESERVING_SNAPSHOT_SQL, [p.childId, childRec.snapshot]);
  const zones = [p.tz, ...slots.map((s) => s.tz), ...teacherRec.items.map((r) => r.tz), ...childRec.items.map((r) => r.tz)];
  const fromDate = new Date(Math.max(now.getTime(), zonedToUtc(p.startDate, '00:00', p.tz).getTime()));
  const regimes = offsetRegimes(zones, fromDate);
  // H-02: حوالين كل تغيير توقيت في السنة (±٨ أيام) — كل تاريخ بالتحويل الفعلي (الساعة اللي مش موجودة بتتأخر لقدام، زي التوليد).
  const windows = transitionWindows(zones, fromDate);
  const dstNote = ' (in at least one DST period of the year)';

  if (selfConflicts(items, regimes).length || items.some((it, i) => exactConflicts([it], items.slice(i + 1), windows).length)) {
    throw new ApiError('validation', 'schedule entries overlap each other');
  }
  if (outsideAvailability(items, slots, regimes).length || exactAvailabilityMisses(items, slotRows, windows).length) {
    throw new ApiError('conflict', `schedule is outside the teacher's availability${dstNote}`);
  }
  if (recurringConflicts(items, teacherRec.items, regimes).length || exactConflicts(items, teacherRec.items, windows).length) {
    throw new ApiError('conflict', `schedule overlaps another subscription of this teacher${dstNote}`);
  }
  if (recurringConflicts(items, childRec.items, regimes).length || exactConflicts(items, childRec.items, windows).length) {
    throw new ApiError('conflict', 'schedule overlaps another subscription of this child');
  }

  // مواعيد محددة جاية لكل تاريخ لوحده: التجارب + الحصص المتأجلة/التعويض + (M-01) الحصص المتولدة اللي بيدّيها المدرس ده كبديل
  // (الجدول بتاعها عند مدرس تاني، فمش في teacherRec). المتولدة اللي مدرسها هو مدرس اشتراكها اتفحصت فوق مع الجداول.
  const nowIso = now.toISOString();
  const [tTrials, tLessons, cTrials, cLessons] = await Promise.all([
    upcomingBookedTrials(db, t.id, nowIso), upcomingLessons(db, t.id, nowIso), upcomingChildTrials(db, p.childId, nowIso), upcomingChildLessons(db, p.childId, nowIso),
  ]);
  tx.assert(UPCOMING_BOOKED_SNAPSHOT_SQL, [t.id, nowIso, bookedSnapshot(tTrials)]);
  tx.assert(UPCOMING_LESSONS_SNAPSHOT_SQL, [t.id, nowIso, lessonsSnapshot(tLessons)]);
  tx.assert(CHILD_UPCOMING_SNAPSHOT_SQL, [p.childId, nowIso, bookedSnapshot(cTrials)]);
  tx.assert(CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, [p.childId, nowIso, lessonsSnapshot(cLessons)]);
  const oneOffs = [
    ...tTrials, ...cTrials,
    // M-09: من الاشتراك القديم (التغيير) بيتشال المتولد بس — المتأجلة والتعويض (من غير schedule_id) بتفضل، فبتتفحص.
    ...tLessons.filter((l) => !l.schedule_id || (l.subscription_id !== excl && l.teacher_id !== l.sub_teacher_id)),
    ...cLessons.filter((l) => !l.schedule_id),
  ];
  for (const o of oneOffs) {
    const os = Date.parse(o.starts_at);
    const oe = os + o.duration_min * 60_000;
    for (const it of items) {
      if (occurrencesIn(it, os - 26 * 3_600_000, oe).some((x) => x.start < oe && os < x.end)) throw new ApiError('conflict', 'schedule overlaps an upcoming trial or lesson');
    }
  }
}

/** الفحص الفعلي للإتاحة جوه شبابيك تغيير التوقيت: كل ميعاد لازم يبقى جوه موعد إتاحة (متجمع) في نفس التاريخ. */
function exactAvailabilityMisses(items: readonly DatedRecurring[], slotRows: Parameters<typeof expandAvailability>[0], windows: readonly [number, number][]) {
  const misses: string[] = [];
  if (!slotRows.length) return items.map((i) => i.ref);
  const tz = slotRows[0]!.tz;
  for (const [a, b] of windows) {
    const from = addDays(localDate(new Date(a), tz), -1);
    const days = Math.ceil((b - a) / 86_400_000) + 3;
    const occ = expandAvailability(slotRows, from, days, null).map((o) => [Date.parse(o.starts_at), Date.parse(o.ends_at)] as const);
    for (const it of items) {
      for (const x of occurrencesIn(it, a, b)) if (!occ.some(([s, e]) => s <= x.start && x.end <= e)) misses.push(`${it.ref}@${x.date}`);
    }
  }
  return misses;
}
export { exactAvailabilityMisses };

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

/** مواعيد اتحطت في نفس الـ batch (لسه مش في الـ DB) — للمدرس `t:<id>` وللطفل `c:<id>` (H-02: تضارب جوه نفس دفعة التوليد). */
export type BatchSeen = Map<string, [number, number][]>;
const seenHit = (seen: BatchSeen, key: string, s: number, e: number) => (seen.get(key) ?? []).some(([a, b]) => a < e && s < b);
const seenAdd = (seen: BatchSeen, key: string, s: number, e: number) => seen.set(key, [...(seen.get(key) ?? []), [s, e]]);

/**
 * الحصص لأسبوعين قدام (بتوقيت الجدول) — مرة واحدة بس لكل (جدول، تاريخ): الموجودة بتتخطى، وUNIQUE في الـ DB آخر خط.
 * H-02: كل ميعاد بيتفحص لوحده (وقت الاشتراك كمان) ضد الصفوف الموجودة للمدرس والطفل + اللي اتحط في نفس الدفعة (`seen`).
 * L-03: الصفوف المشغولة للشباك كله بتتقرا مرة واحدة (batch) والمقارنة في الذاكرة.
 * M-07: المدرس مبقاش قابل للحجز (متعلق/حسابه اتقفل) ← مفيش توليد والـ watermark مبيتقدمش (مهمة teacher_reassign شايلة الموضوع)؛
 * ميعاد برّا الإتاحة ← تضارب `teacher_unavailable`. + شرط commit على الملف والإتاحة.
 * M-03: الميعاد المتضارب مبيضيعش — بيتسجل في lesson_conflicts (مرة واحدة لكل جدول/تاريخ) + حدث lesson.generationConflict.
 * تضارب اتلغى قبل كده ← بيتفتح تاني. M-08: تضارب اتحل (تعويض/تجاهل/إعادة) ← التاريخ ده مبيتولدش تاني أبدًا؛ تضارب مفتوح
 * والميعاد بقى فاضي ← الحصة بتتولد والتضارب بيتقفل `regenerated` في نفس الـ batch (والمهمة بتتقفل بالحدث).
 * `strict` (إنشاء/تغيير — قرار أحمد): أي تضارب معروف ← 409 بدل التسجيل؛ التسجيل للتوليد بالـ Cron والرجوع من الإيقاف بس.
 * `ignore` (H-04): حصص بتتشال في نفس الـ batch — بتتستثنى من الفحص في الذاكرة ومن شروط الـ commit.
 */
async function generate(
  db: D1Database, tx: HandlerTx, s: GenSub, scheds: readonly ScheduleRow[], minutes: number, now: Date, horizon: number,
  o: { seen?: BatchSeen; ignore?: readonly string[]; strict?: boolean } = {},
) {
  const seen = o.seen ?? new Map();
  const ignore = new Set(o.ignore ?? []);
  const tz = s.schedule_tz;
  const today = localDate(now, tz);
  const end = addDays(today, horizon - 1);
  let from = today > s.start_date ? today : s.start_date;
  if (s.lessons_generated_until && addDays(s.lessons_generated_until, 1) > from) from = addDays(s.lessons_generated_until, 1);
  if (s.status === 'paused' && s.pause_return_date && s.pause_return_date > from) from = s.pause_return_date;
  let last = end;
  if (s.end_date && addDays(s.end_date, -1) < last) last = addDays(s.end_date, -1);
  let created = 0;
  let conflicts = 0;
  let regenerated = 0;
  if (from <= last) {
    if (!(await db.prepare(BOOKABLE_TEACHER_SQL).bind(s.teacher_id).first())) {
      if (o.strict) throw new ApiError('conflict', 'teacher is inactive or has no linked active teacher account');
      return { created, conflicts, regenerated, until: null, blocked: true };
    }
    const [have, prior] = await db.batch([
      db.prepare('SELECT schedule_id, local_date FROM lessons WHERE subscription_id = ?1 AND schedule_id IS NOT NULL AND deleted_at IS NULL AND local_date >= ?2').bind(s.id, from),
      db.prepare('SELECT id, schedule_id, local_date, status, opened_at FROM lesson_conflicts WHERE subscription_id = ?1 AND local_date >= ?2 AND deleted_at IS NULL').bind(s.id, from),
    ]);
    const exists = new Set((have!.results as { schedule_id: string; local_date: string }[]).map((r) => `${r.schedule_id}|${r.local_date}`));
    type Prior = { id: string; schedule_id: string; local_date: string; status: string; opened_at: string };
    const known = new Map((prior!.results as Prior[]).map((r) => [`${r.schedule_id}|${r.local_date}`, r]));
    const winStart = zonedToUtc(from, '00:00', tz);
    const winEnd = new Date(zonedToUtc(addDays(last, 1), '00:00', tz).getTime() + 60 * 60_000);
    const [tBusy, cBusy, slotRows] = await Promise.all([
      busyFor(db, { teacherId: s.teacher_id }, winStart, winEnd, { projected: false }), busyFor(db, { childId: s.child_id }, winStart, winEnd, { projected: false }),
      availabilityOf(db, s.teacher_id),
    ]);
    const slotTz = slotRows[0]?.tz ?? CAIRO_TZ;
    const availFrom = addDays(localDate(winStart, slotTz), -1);
    const availDays = Math.ceil((winEnd.getTime() - winStart.getTime()) / 86_400_000) + 3;
    const avail = expandAvailability(slotRows, availFrom, availDays, null).map((x) => [Date.parse(x.starts_at), Date.parse(x.ends_at)] as const);
    const hit = (rows: readonly { id: string; starts_at: string; ends_at: string }[], a: number, b: number) =>
      rows.some((r) => !ignore.has(r.id) && Date.parse(r.starts_at) < b && a < Date.parse(r.ends_at));
    const at = now.toISOString();
    let wrote = false;
    for (let d = from; d <= last; d = addDays(d, 1)) {
      for (const sc of scheds) {
        const key = `${sc.id}|${d}`;
        if (weekdayOf(d) !== sc.weekday || exists.has(key)) continue;
        const prev = known.get(key);
        if (prev?.status === 'resolved') continue; // M-08: اتحل (تعويض/تجاهل/إعادة) — مبيتولدش تاني
        const st = zonedToUtc(d, sc.start_local, sc.tz);
        if (st.getTime() <= now.getTime()) continue;
        const a = st.getTime();
        const b = a + minutes * 60_000;
        const tb = hit(tBusy, a, b) || seenHit(seen, `t:${s.teacher_id}`, a, b);
        const cb = hit(cBusy, a, b) || seenHit(seen, `c:${s.child_id}`, a, b);
        const off = !avail.some(([x, y]) => x <= a && b <= y);
        if (tb || cb || off) {
          const reason: ConflictReason = tb && cb ? 'both_busy' : tb ? 'teacher_busy' : cb ? 'child_busy' : 'teacher_unavailable';
          if (o.strict) throw new ApiError('conflict', `the lesson on ${d} ${reason === 'teacher_unavailable' ? "is outside the teacher's availability" : `collides with an existing booking (${reason})`}`);
          if (prev?.status === 'open') continue; // متسجل ومهمته مفتوحة
          const cid = prev?.id ?? ulid();
          tx.run(
            `INSERT INTO lesson_conflicts (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, reason_key, status, opened_at,
               created_at, created_by, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'open', ?10, ?10, ?11, ?10)
             ON CONFLICT (schedule_id, local_date) DO UPDATE SET status = 'open', opened_at = excluded.opened_at, reason_key = excluded.reason_key,
               teacher_id = excluded.teacher_id, starts_at = excluded.starts_at, resolution_key = NULL, resolved_at = NULL, resolved_by = NULL,
               resolved_lesson_id = NULL, updated_at = excluded.updated_at
             WHERE lesson_conflicts.status = 'cancelled'`,
            [cid, s.id, s.family_id, sc.id, d, s.teacher_id, st.toISOString(), minutes, reason, at, tx.actor],
            { entity: 'lesson_conflicts', entityId: cid, action: prev ? 'reopen' : 'create', after: { subscription_id: s.id, schedule_id: sc.id, local_date: d, reason_key: reason } },
          );
          tx.emit('lesson.generationConflict', { conflictId: cid, subscriptionId: s.id, familyId: s.family_id, teacherId: s.teacher_id, status: 'open', openedAt: at });
          conflicts++;
          continue;
        }
        const en = new Date(b);
        assertFreeAtCommit(tx, { teacherId: s.teacher_id }, st, en, undefined, o.ignore);
        assertFreeAtCommit(tx, { childId: s.child_id }, st, en, undefined, o.ignore);
        seenAdd(seen, `t:${s.teacher_id}`, a, b);
        seenAdd(seen, `c:${s.child_id}`, a, b);
        const lid = ulid();
        tx.run(
          `INSERT INTO lessons (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, status, created_at, created_by, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'scheduled', ?9, ?10, ?9)`,
          [lid, s.id, s.family_id, sc.id, d, s.teacher_id, st.toISOString(), minutes, at, tx.actor],
          { entity: 'lessons', entityId: lid, action: 'generate', after: { subscription_id: s.id, schedule_id: sc.id, local_date: d, starts_at: st.toISOString() } },
        );
        wrote = true;
        created++;
        if (prev?.status === 'open') {
          // M-08: الميعاد بقى فاضي ← التضارب بيتقفل مع الحصة (atomic) — لو اتحل في نفس اللحظة من التنسيق ← الـ batch كله بيترفض.
          tx.assert(CONFLICT_OPEN_SQL, [prev.id, prev.opened_at]);
          tx.run(
            `UPDATE lesson_conflicts SET status = 'resolved', resolution_key = 'regenerated', resolved_lesson_id = ?2, resolved_at = ?3, updated_at = ?3
             WHERE id = ?1 AND status = 'open'`,
            [prev.id, lid, at],
            { entity: 'lesson_conflicts', entityId: prev.id, action: 'auto_regenerate', after: { status: 'resolved', resolution_key: 'regenerated', resolved_lesson_id: lid } },
          );
          tx.emit('lesson.generationConflict', { conflictId: prev.id, subscriptionId: s.id, familyId: s.family_id, teacherId: s.teacher_id, status: 'resolved', openedAt: prev.opened_at });
          regenerated++;
        }
      }
    }
    if (wrote) {
      tx.assert(BOOKABLE_TEACHER_SQL, [s.teacher_id]);
      tx.assert(AVAILABILITY_SNAPSHOT_SQL, [s.teacher_id, availabilitySnapshot(slotRows)]);
    }
  }
  const until = s.lessons_generated_until && s.lessons_generated_until > end ? s.lessons_generated_until : end;
  return { created, conflicts, regenerated, until: until !== s.lessons_generated_until ? until : null, blocked: false };
}

/** الحصص المجدولة الجاية بتتشال (بعلامة) — الإيقاف، والإيقاف المؤقت، والتغيير. `generatedOnly`: المتأجلة (حصص محددة) بتفضل. */
function dropFutureLessons(tx: HandlerTx, subId: string, now: Date, reason: string, opts: { generatedOnly?: boolean; beforeIso?: string } = {}) {
  const at = now.toISOString();
  const extra = opts.generatedOnly ? 'AND schedule_id IS NOT NULL' : opts.beforeIso ? 'AND (schedule_id IS NOT NULL OR starts_at < ?3)' : '';
  tx.run(
    `UPDATE lessons SET deleted_at = ?2, updated_at = ?2 WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2 ${extra}`,
    opts.beforeIso && !opts.generatedOnly ? [subId, at, opts.beforeIso] : [subId, at],
    { entity: 'lessons', entityId: subId, action: 'drop_future', after: { subscription_id: subId, reason } },
  );
}

/**
 * التضاربات المفتوحة بقت مالهاش لازمة (الاشتراك وقف أو اتغير ← كلها؛ إيقاف مؤقت ← الجاية بس) ← cancelled + حدث لكل واحد
 * (tasks بتقفل مهمته). لقطة الـ ids جوه نفس الـ batch: تضارب اتسجل في نفس اللحظة ← الطلب بيتعاد.
 */
async function cancelConflicts(db: D1Database, tx: HandlerTx, sub: SubscriptionRow, now: Date, futureOnly: boolean) {
  const open = await openConflictsOf(db, sub.id);
  tx.assert(OPEN_CONFLICTS_SNAPSHOT_SQL, [sub.id, open.map((c) => c.id).join(',')]);
  const at = now.toISOString();
  const targets = futureOnly ? open.filter((c) => c.starts_at > at) : open;
  if (!targets.length) return;
  tx.run(
    `UPDATE lesson_conflicts SET status = 'cancelled', resolution_key = 'subscription_closed', resolved_at = ?2, updated_at = ?2
     WHERE status = 'open' AND id IN (SELECT value FROM json_each(?1))`,
    [JSON.stringify(targets.map((c) => c.id)), at],
    { entity: 'lesson_conflicts', entityId: sub.id, action: 'cancel', after: { subscription_id: sub.id, conflicts: targets.length } },
  );
  for (const c of targets) {
    tx.emit('lesson.generationConflict', { conflictId: c.id, subscriptionId: sub.id, familyId: sub.family_id, teacherId: c.teacher_id, status: 'cancelled', openedAt: c.opened_at });
  }
}

const DROP_WHERE = `subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND schedule_id IS NOT NULL AND starts_at > ?2`;
/** شرط: الحصص المتولدة الجاية للاشتراك ?1 (بعد ?2) هي بالظبط ids ?3 (عددهم ?4). */
const DROP_SET_SQL = `SELECT 1 WHERE (SELECT COUNT(*) FROM lessons WHERE ${DROP_WHERE}) = ?4
  AND (SELECT COUNT(*) FROM lessons WHERE ${DROP_WHERE} AND id IN (SELECT value FROM json_each(?3))) = ?4`;

// ---------- الكتابة: الاشتراك ----------

async function insertSubscription(ctx: Ctx, p: Plan, money: { priceId: string | null; amount: number; currency: string }, input: Input, ignore?: readonly string[]) {
  const { db, tx, now } = ctx;
  const cap = await checkCapacity(ctx, p.teacherId, p.pkg.lesson_minutes * p.schedules.length, p.replaces?.teacher_id === p.teacherId ? p.replaces.id : '', input);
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
    { entity: 'subscriptions', entityId: subId, action: 'create', after: { ...row, capacity_override_reason_key: cap.override } },
  );
  const inserted = insertSchedules(tx, subId, p, at);
  // التوليد الأول في نفس الطلب — كل حصة بتتفحص لوحدها كمان (H-02). قرار أحمد: تضارب معروف وقت الإنشاء/التغيير ← 409 (strict)،
  // مش تضارب متسجل — lesson_conflicts للتوليد بالـ Cron والرجوع من الإيقاف بس.
  await generate(db, tx, sub, inserted, p.pkg.lesson_minutes, now, horizon, { ignore, strict: true });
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
  if (s.status === 'paused') assertPauseSnapshot(ctx.tx, s);
  return { s, exp, at: ctx.now.toISOString() };
}

/**
 * تغيير الباقة أو المدرس أو الجدول = سطر جديد بيقفل القديم (end_date + `changed`) ويشاور عليه (replaces_subscription_id).
 * من النهارده (أو من بداية القديم لو لسه مبدأش). الباقة نفسها ← نفس السعر المتفق عليه (snapshot القديم)؛ باقة تانية ← السعر الساري.
 * حصص القديم المتولدة الجاية بتتشال، والجديد بيتولدله من دلوقتي.
 */
export async function change(ctx: Ctx, subId: string, input: Input, returningReleased = false) {
  const { db, tx, now } = ctx;
  const { s: old, exp, at } = await loadSub(ctx, subId, input, returningReleased ? ['paused'] : ['active']);
  if (returningReleased && !old.pause_released_on) throw new ApiError('conflict', 'pause reservation is not released');
  if (returningReleased && has(input, 'package_id') && input.package_id !== old.package_id) fail('resume preserves the existing package; change it after returning');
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
  if (same && !returningReleased) fail('nothing to change (package_id, teacher_id, schedules or tz)');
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
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, pause_return_date = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [old.id, at, exp, SYSTEM_STOP_REASON, effective],
    { entity: 'subscriptions', entityId: old.id, action: 'change_close', before: { status: old.status }, after: { status: 'stopped', stop_reason_key: SYSTEM_STOP_REASON, end_date: effective } },
  );
  // (أ-٤) حد التغيير: الحصص `scheduled` المتولدة اللي بتبدأ بعد دلوقتي (= من بداية يوم التغيير بتوقيت الجدول أو بعده) بس.
  // اللي اتعملت/غاب فيها حد/فاتت مبتتلمسش خالص.
  const dropped = (await db
    .prepare(`SELECT id FROM lessons WHERE ${DROP_WHERE}`)
    .bind(old.id, now.toISOString())
    .all<{ id: string }>()).results.map((r) => r.id);
  dropFutureLessons(tx, old.id, now, 'subscription_changed', { generatedOnly: true });
  // H-04: الحصص المستثناة من فحص الجديد = بالظبط اللي الـ UPDATE فوق هيشيلها (لو حصة اتأجلت/اتضافت في النص ← الطلب بيتعاد).
  tx.assert(DROP_SET_SQL, [old.id, now.toISOString(), JSON.stringify(dropped), dropped.length]);
  await cancelConflicts(db, tx, old, now, false);
  const { subId: newId, capacity: cap } = await insertSubscription(ctx, p, money, input, dropped);
  if (returningReleased) tx.emit('subscription.resumed', { subscriptionId: newId, familyId, replacesSubscriptionId: old.id });
  else tx.emit('subscription.changed', { subscriptionId: newId, familyId, replacesSubscriptionId: old.id });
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
  const n = note(input.note);
  const { s, exp, at } = await loadSub(ctx, subId, input, ['active']);
  const until = addDays(localDate(ctx.now, s.schedule_tz), -1);
  const policy = pauseDates(ctx.now, await pausePolicy(ctx.db));
  const pauseId = ulid();
  ctx.tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [s.family_id]);
  ctx.tx.run(
    `UPDATE subscriptions SET status = 'paused', paused_at = ?2, pause_return_date = ?4, lessons_generated_until = ?5, pause_note = ?6,
       pause_id = ?7, pause_hold_until = ?8, pause_warning_on = ?9, pause_warned_at = NULL, pause_released_on = NULL, updated_at = ?2
     WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, ret, s.lessons_generated_until && s.lessons_generated_until < until ? s.lessons_generated_until : until, n, pauseId, policy.holdUntil, policy.warningOn],
    { entity: 'subscriptions', entityId: s.id, action: 'pause', before: { status: s.status }, after: { status: 'paused', pause_return_date: ret, pause_note: n, pause_id: pauseId, pause_hold_until: policy.holdUntil, pause_warning_on: policy.warningOn } },
  );
  // A return on/after expiry is not an automatic return; no future appointments are retained for it.
  dropFutureLessons(ctx.tx, s.id, ctx.now, 'subscription_paused', ret < policy.holdUntil ? { beforeIso: zonedToUtc(ret, '00:00', s.schedule_tz).toISOString() } : {});
  await cancelConflicts(ctx.db, ctx.tx, s, ctx.now, true);
  ctx.tx.emit('subscription.paused', { subscriptionId: s.id, familyId: s.family_id, returnDate: ret });
  await commit(ctx.tx);
  return getOne(ctx, s.id);
}

/**
 * رجوع بدري (يدوي). M-02: الـ watermark بيرجع لإمبارح **بتوقيت جدول الاشتراك** والتوليد بيبدأ من النهارده — الحصص الموجودة
 * (من تاريخ الرجوع الأصلي) بتفضل (UNIQUE + الموجود بيتخطى)، والفجوة بين النهارده والرجوع بتتملي. اللي وقتها اتحجز في فترة
 * الإيقاف ← تضارب متسجل ومهمة للتنسيق (`conflicts`)، مش بيضيع.
 */
export async function resume(ctx: Ctx, subId: string, input: Input) {
  const { db, tx, now } = ctx;
  const current = await getSubscriptionScoped(db, ctx.auth, subId);
  if (current.status === 'paused' && current.pause_released_on) return change(ctx, subId, input, true);
  const { s, exp, at } = await loadSub(ctx, subId, input, ['paused']);
  if (!s.pause_id || !s.pause_hold_until || s.pause_hold_until <= cairoToday(now)) throw new ApiError('conflict', 'pause hold is awaiting initialization or release; reload after the scheduled check');
  if (has(input, 'teacher_id') || has(input, 'schedules') || has(input, 'tz') || has(input, 'package_id')) fail('schedule changes on resume require a released reservation');
  tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [s.family_id]);
  const pkg = (await getPackage(db, s.package_id))!;
  const horizon = await horizonDays(db);
  const yesterday = addDays(localDate(now, s.schedule_tz), -1);
  const g = await generate(db, tx, { ...s, status: 'active', pause_return_date: null, lessons_generated_until: yesterday }, await schedulesOf(db, s.id), pkg.lesson_minutes, now, horizon);
  tx.run(
    `UPDATE subscriptions SET status = 'active', paused_at = NULL, pause_return_date = NULL, pause_id = NULL, pause_hold_until = NULL, pause_warning_on = NULL, pause_warned_at = NULL, pause_released_on = NULL, lessons_generated_until = ?4, updated_at = ?2
     WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, g.until ?? yesterday],
    { entity: 'subscriptions', entityId: s.id, action: 'resume', before: { status: 'paused', pause_return_date: s.pause_return_date }, after: { status: 'active' } },
  );
  endPauseHold(tx, s);
  tx.emit('subscription.resumed', { subscriptionId: s.id, familyId: s.family_id });
  await commit(tx);
  return { ...(await getOne(ctx, s.id)), conflicts: g.conflicts, regenerated: g.regenerated, teacher_unavailable: g.blocked };
}

/** إيقاف بسبب إجباري (مفتاح من STOP_REASON_KEYS — `changed` للنظام بس). من النهارده، والحصص الجاية بتتشال. */
export async function stop(ctx: Ctx, subId: string, input: Input) {
  const reason = oneOf(input.stop_reason_key, STOP_REASON_KEYS.filter((k) => !SYSTEM_STOP_REASONS.includes(k)), 'stop_reason_key');
  const n = note(input.note);
  const { s, exp, at } = await loadSub(ctx, subId, input, ['active', 'paused']);
  const today = cairoToday(ctx.now);
  const end = s.start_date > today ? s.start_date : today;
  ctx.tx.run(
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, pause_return_date = NULL, stop_note = ?6, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, reason, end, n],
    { entity: 'subscriptions', entityId: s.id, action: 'stop', before: { status: s.status }, after: { status: 'stopped', stop_reason_key: reason, end_date: end, stop_note: n } },
  );
  dropFutureLessons(ctx.tx, s.id, ctx.now, 'subscription_stopped');
  await cancelConflicts(ctx.db, ctx.tx, s, ctx.now, false);
  endPauseHold(ctx.tx, s);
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
  if (sub.status === 'paused') {
    if (!sub.pause_hold_until || sub.pause_released_on || sub.pause_hold_until <= cairoToday(ctx.now) || (sub.pause_return_date !== null && sub.pause_return_date >= sub.pause_hold_until)) throw new ApiError('conflict', 'subscription has no scheduled return; resume with a valid reservation first');
    assertPauseSnapshot(ctx.tx, sub);
  }
  // اختبار (ج): إيقاف/إيقاف مؤقت في نفس اللحظة ← الاشتراك اتغير ← التأجيل بيترفض كله (والعكس: الإيقاف بيشيل الحصة الجديدة بالـ SQL).
  ctx.tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [sub.id, sub.status, sub.updated_at]);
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

// ---------- تضارب التوليد (M-03) ----------

function conflictView(c: ConflictRow) {
  return {
    id: c.id, subscription_id: c.subscription_id, family_id: c.family_id, schedule_id: c.schedule_id, local_date: c.local_date, teacher_id: c.teacher_id,
    starts_at: c.starts_at, duration_min: c.duration_min, reason_key: c.reason_key, status: c.status, opened_at: c.opened_at,
    resolution_key: c.resolution_key, resolved_lesson_id: c.resolved_lesson_id, resolved_at: c.resolved_at, note: c.note, updated_at: c.updated_at,
    cairo: localSide(c.starts_at, new Date(Date.parse(c.starts_at) + c.duration_min * 60_000).toISOString(), CAIRO_TZ),
  };
}

/** التضاربات جوه النطاق (المدرس own ← تضاربات حصصه هو). فلاتر: status (الافتراضي open)، subscription_id. */
export async function listConflicts(ctx: Ctx, q: Record<string, string | undefined>) {
  const s = subscriptionScopeWhere(ctx.auth, 'lesson_conflicts');
  const where = ['deleted_at IS NULL', s.sql, 'status = ?'];
  const params: unknown[] = [...s.params, oneOf(q.status ?? 'open', ['open', 'resolved', 'cancelled'] as const, 'status')];
  if (q.subscription_id) (where.push('subscription_id = ?'), params.push(q.subscription_id));
  const { results } = await ctx.db.prepare(`SELECT * FROM lesson_conflicts WHERE ${where.join(' AND ')} ORDER BY starts_at, id LIMIT ${LIST_LIMIT_MAX}`).bind(...params).all<ConflictRow>();
  return { conflicts: results.map(conflictView) };
}

/**
 * حل التضارب — atomic (الحصة + حالة التضارب في نفس الـ batch، و `WHERE status = 'open' AND updated_at = ?` + tx.expect):
 * حلّين في نفس اللحظة ← واحد بس بيعدي وحصة واحدة بس بتتعمل.
 * - `makeup`: حصة تعويض في ميعاد تاني (نفس شروط التأجيل: مستقبل، جوه الإتاحة، المدرس والطفل فاضيين).
 * - `regenerate`: الحصة في ميعادها الأصلي لو بقى فاضي (schedule_id + local_date ← UNIQUE آخر خط).
 * - `dismiss`: من غير حصة (مثلًا اتفقوا يعوضوها بطريقة تانية).
 */
export async function resolveConflict(ctx: Ctx, conflictId: string, input: Input) {
  const { db, tx, now } = ctx;
  const action = oneOf(input.action, CONFLICT_RESOLVE_ACTIONS, 'action');
  const n = note(input.note);
  const sc = subscriptionScopeWhere(ctx.auth, 'lesson_conflicts');
  const c = await db.prepare(`SELECT * FROM lesson_conflicts WHERE id = ? AND deleted_at IS NULL AND ${sc.sql}`).bind(conflictId, ...sc.params).first<ConflictRow>();
  if (!c) throw new ApiError('not_found', 'conflict not found');
  const exp = expected(input.expected_updated_at);
  if (exp !== c.updated_at) throw new ApiError('conflict', 'conflict changed since you loaded it; reload');
  if (c.status !== 'open') throw new ApiError('conflict', `conflict is already ${c.status}`);
  tx.expect('lesson_conflicts', c.id, exp);
  const at = now.toISOString();
  let lessonId: string | null = null;
  if (action !== 'dismiss') {
    const sub = (await db.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(c.subscription_id).first<SubscriptionRow>())!;
    if (sub.status !== 'active') throw new ApiError('conflict', `subscription is ${sub.status}`);
    tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [sub.id, sub.status, sub.updated_at]);
    const familyId = await canonicalFamilyId(db, c.family_id);
    if (familyId !== c.family_id) throw new ApiError('conflict', 'family is being merged; retry');
    tx.assert(CANONICAL_FAMILY_SQL, [familyId]);
    const start = action === 'makeup' ? utcInstant(input.starts_at, 'starts_at') : new Date(c.starts_at);
    if (start.getTime() <= now.getTime()) throw new ApiError(action === 'makeup' ? 'validation' : 'conflict', 'lesson time is in the past');
    const teacherId = action === 'makeup' && has(input, 'teacher_id') ? id(input.teacher_id, 'teacher_id') : sub.teacher_id;
    const end = new Date(start.getTime() + c.duration_min * 60_000);
    await assertBookable(ctx, teacherId);
    await assertInAvailability(ctx, teacherId, start, end);
    await assertTeacherFree(db, tx, teacherId, start, end);
    await assertChildFree(db, tx, sub.child_id, start, end);
    lessonId = ulid();
    const regen = action === 'regenerate';
    tx.run(
      `INSERT INTO lessons (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, status, created_at, created_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'scheduled', ?9, ?10, ?9)`,
      [lessonId, c.subscription_id, familyId, regen ? c.schedule_id : null, regen ? c.local_date : null, teacherId, start.toISOString(), c.duration_min, at, tx.actor],
      { entity: 'lessons', entityId: lessonId, action: 'create', after: { subscription_id: c.subscription_id, teacher_id: teacherId, starts_at: start.toISOString(), conflict_id: c.id } },
    );
  }
  const resolution = action === 'makeup' ? 'makeup' : action === 'regenerate' ? 'regenerated' : 'dismissed';
  tx.run(
    `UPDATE lesson_conflicts SET status = 'resolved', resolution_key = ?4, resolved_lesson_id = ?5, resolved_at = ?2, resolved_by = ?6, note = COALESCE(?7, note), updated_at = ?2
     WHERE id = ?1 AND status = 'open' AND updated_at = ?3`,
    [c.id, at, exp, resolution, lessonId, me(ctx.auth), n],
    { entity: 'lesson_conflicts', entityId: c.id, action: 'resolve', before: { status: 'open' }, after: { status: 'resolved', resolution_key: resolution, resolved_lesson_id: lessonId, note: n } },
  );
  tx.emit('lesson.generationConflict', { conflictId: c.id, subscriptionId: c.subscription_id, familyId: c.family_id, teacherId: c.teacher_id, status: 'resolved', openedAt: c.opened_at });
  await commit(tx);
  return { conflict: conflictView((await getConflict(db, c.id))!) };
}

// ---------- الـ Cron والـ job ----------

/** دفعة توليد (job): اشتراكات حصصها متولدة لأقل من الأفق، بالترتيب بعد الـ cursor. فحص «مشغول» لكل حصة + tx.assert. */
export async function generateBatch(db: D1Database, tx: HandlerTx, cursor: string | null, now: Date, limit: number) {
  const horizon = await horizonDays(db);
  const until = addDays(cairoToday(now), horizon - 1);
  const rows = await subscriptionsNeedingLessons(db, until, cursor ?? '', limit, cairoToday(now));
  let created = 0;
  const seen: BatchSeen = new Map(); // H-02: تضارب بين حصص نفس الدفعة (لسه مش في الـ DB)
  for (const s of rows) {
    if (s.status === 'paused') assertPauseSnapshot(tx, s);
    const pkg = (await getPackage(db, s.package_id))!;
    const g = await generate(db, tx, s, await schedulesOf(db, s.id), pkg.lesson_minutes, now, horizon, { seen });
    created += g.created;
    if (g.until === null) continue;
    // cache التوليد (زي stage_cached_at): مبيغيرش updated_at عشان ميكسرش تعديل حد فاتح الاشتراك، بس الحالة لازم متتغيرش.
    tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [s.id, s.status, s.updated_at]);
    tx.run(`UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1 AND updated_at = ?3`, [s.id, g.until, s.updated_at], {
      entity: 'subscriptions', entityId: s.id, action: 'generate_lessons', after: { lessons_generated_until: g.until, created: g.created, conflicts: g.conflicts },
    });
  }
  return { cursor: rows.length ? rows[rows.length - 1]!.id : cursor, done: rows.length < limit, processed: created };
}

/** الرجوع التلقائي من الإيقاف المؤقت يوم الرجوع (بتوقيت القاهرة) — صفحة محدودة، والـ job بيولّد الحصص بعدها. */
export async function autoResume(db: D1Database, tx: HandlerTx, today: string, now: Date, limit = 100) {
  const { results } = await db.prepare(`SELECT s.* FROM subscriptions s JOIN families f ON f.id = s.family_id
    WHERE s.status = 'paused' AND s.deleted_at IS NULL AND s.pause_id IS NOT NULL AND s.pause_released_on IS NULL
      AND s.pause_return_date <= ?1 AND s.pause_hold_until > ?1 AND s.pause_return_date < s.pause_hold_until
      AND f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL ORDER BY s.id LIMIT ?2`)
    .bind(today, limit).all<SubscriptionRow>();
  const at = now.toISOString();
  for (const r of results) {
    tx.expect('subscriptions', r.id, r.updated_at);
    assertPauseSnapshot(tx, r);
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [r.family_id]);
    tx.run(`UPDATE subscriptions SET status = 'active', paused_at = NULL, pause_return_date = NULL, pause_id = NULL, pause_hold_until = NULL,
      pause_warning_on = NULL, pause_warned_at = NULL, pause_released_on = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3 AND status = 'paused'`, [r.id, at, r.updated_at], {
      entity: 'subscriptions', entityId: r.id, action: 'resume', before: { status: 'paused', pause_return_date: r.pause_return_date }, after: { status: 'active', auto: true },
    });
    endPauseHold(tx, r);
    tx.emit('subscription.resumed', { subscriptionId: r.id, familyId: r.family_id });
  }
  return results.length;
}

/** Task 7b: bounded, idempotent hold transitions, executed by the existing Cron runtime. */
export async function processPauseHolds(db: D1Database, tx: HandlerTx, now: Date, limit = 10) {
  const today = cairoToday(now), at = now.toISOString();
  const rows = await pauseHoldCandidates(db, today, limit);
  const legacyPolicy = rows.some((r) => !r.pause_id) ? await pausePolicy(db) : null;
  for (const s of rows) {
    const legacy = !s.pause_id;
    const pauseId = s.pause_id ?? ulid();
    const dates = legacy ? pauseDates(new Date(s.paused_at ?? s.updated_at), legacyPolicy!) : { holdUntil: s.pause_hold_until!, warningOn: s.pause_warning_on! };
    const release = today >= dates.holdUntil;
    const dueForAuto = s.pause_return_date !== null && s.pause_return_date <= today && s.pause_return_date < dates.holdUntil;
    const warn = !release && !dueForAuto && !s.pause_warned_at && dates.warningOn <= today;
    if (!legacy && !release && !warn) continue;
    tx.expect('subscriptions', s.id, s.updated_at);
    assertPauseSnapshot(tx, s);
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [s.family_id]);
    tx.run(`UPDATE subscriptions SET pause_id = ?4, pause_hold_until = ?5, pause_warning_on = ?6, pause_warned_at = ?7,
      pause_released_on = ?8, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3 AND status = 'paused' AND pause_released_on IS NULL`,
      [s.id, at, s.updated_at, pauseId, dates.holdUntil, dates.warningOn, warn ? at : s.pause_warned_at, release ? dates.holdUntil : null],
      { entity: 'subscriptions', entityId: s.id, action: release ? 'pause_release' : warn ? 'pause_warning' : 'pause_policy_initialize',
        after: { pause_id: pauseId, pause_hold_until: dates.holdUntil, pause_warning_on: dates.warningOn, pause_released_on: release ? dates.holdUntil : null } });
    if (release || (legacy && s.pause_return_date !== null && s.pause_return_date >= dates.holdUntil)) {
      dropFutureLessons(tx, s.id, now, 'pause_hold_released');
      await cancelConflicts(db, tx, s, now, !release);
    }
    if (release || warn) tx.emit('subscription.pauseHold', { subscriptionId: s.id, familyId: s.family_id, pauseId, phase: release ? 'ended' : 'warning' });
  }
  return rows.length;
  }
