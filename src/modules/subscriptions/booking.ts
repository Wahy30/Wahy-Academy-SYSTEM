// Shared subscription booking operations — extracted from service.ts without behavior changes.
import { ApiError, type ApiErrorReason, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { addDays, isLocalTime, localDate, zonedToUtc } from '../../shared/time';
import { exactConflicts, fromRange, occurrencesIn, offsetRegimes, outsideAvailability, recurringConflicts, selfConflicts, transitionWindows, type DatedRecurring } from '../../shared/recurring';
import { reasonText } from '../../shared/reason-text';
import { zoneLabel } from '../../shared/tz-label';
import { settingNumber } from '../core/queries';
import { CANONICAL_FAMILY_SQL, CHILD_IN_FAMILY_SQL, getFamily } from '../families/queries';
import { computeStage, NOT_DISQUALIFIED_SQL } from '../pipeline/queries';
import { AVAILABILITY_SNAPSHOT_SQL, availabilityOf, availabilitySnapshot, BOOKABLE_TEACHER_SQL, expandAvailability, getTeacher, TEACHER_MAX_UNCHANGED_SQL } from '../teachers/queries';
import { bookedSnapshot, CHILD_UPCOMING_SNAPSHOT_SQL, upcomingBookedTrials, upcomingChildTrials, UPCOMING_BOOKED_SNAPSHOT_SQL } from '../trials/queries';
import { CAPACITY_BLOCK_PERCENT_DEFAULT, CAPACITY_BLOCK_PERCENT_SETTING, CAPACITY_OVERRIDE_KEYS, CAPACITY_WARN_PERCENT_DEFAULT, CAPACITY_WARN_PERCENT_SETTING } from './keys';
import { CHILD_RESERVING_SNAPSHOT_SQL, CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, lessonsSnapshot, reservingRecurring, TEACHER_RESERVING_SNAPSHOT_SQL, upcomingChildLessons, upcomingLessons, UPCOMING_LESSONS_SNAPSHOT_SQL, usedWeeklyMinutes, USED_WEEKLY_MINUTES_UNCHANGED_SQL, type PackageRow, type ScheduleRow, type SubscriptionRow } from './queries';

// Stable domain reason independent of the public API message. ApiError status/message stay unchanged.
export type BookingReason = 'teacher_at_capacity' | 'teacher_unavailable' | 'schedule_conflict' | 'teacher_not_bookable' | 'family_or_child_invalid';
export class BookingError extends ApiError {
  /** `reason` = سبب الحجز اللي مسارات الاستيراد بتقراه ويترجم لمفتاح رفض الصف. `publicReason` = كود السبب اللي بيوصل
   *  للواجهة في جسم الخطأ (E-1) — لما يفضل فاضي، الجسم بيرجع الرسالة الإنجليزية زي الأول.
   *  `details` = معاملات السبب منظمة (أسماء التوقيتين مثلًا) — الواجهة بتبني منها جملة السبب مرة واحدة
   *  بدل ما تعرض النص العام فوق ونص السيرفر الحر تحته (D7، ٩ ديسمبر ٢٠٢٦). */
  constructor(code: ApiError['code'], message: string, readonly reason: BookingReason, publicReason?: ApiErrorReason, details?: Record<string, string>) { super(code,message,publicReason,undefined,details); }
}
export type Input = Record<string, unknown>;
export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
  /** جوه sweep الـcron: مفيش commit جوه الدالة — الـhook بيكومّت مرة واحدة في الآخر. */
  deferCommit?: boolean;
  /** التغيير المجدول اللي التطبيق ده جاي منه (قرار 7 ديسمبر 2026) — بيتكتب في الأثر، ومش جاي من الـrequest. */
  scheduledChange?: { id: string; by: string; at: string; effectiveDate: string };
}

export const fail = (m: string, field?: string): never => {
  throw new ApiError('validation', m, 'field_invalid_format', field);
};
const isAdmin = (auth: Authorization) => auth.principal.kind === 'user' && (auth.principal.role === 'owner' || auth.principal.role === 'admin');

export function oneOf<T extends string>(v: unknown, keys: readonly T[], field: string): T {
  if (!(keys as readonly unknown[]).includes(v)) fail(`${field}: one of ${keys.join(', ')}`, field);
  return v as T;
}
export async function warnPercent(db: D1Database) {
  return Math.min(100, await settingNumber(db, CAPACITY_WARN_PERCENT_SETTING, CAPACITY_WARN_PERCENT_DEFAULT));
}
/** نسبة المنع من الإعدادات (1..100). الافتراضي 100 = المنع عند تعدّي الحد، ولو المالك خفّضها بتمنع قبل كده. */
export async function blockPercent(db: D1Database) {
  return Math.min(100, Math.max(1, await settingNumber(db, CAPACITY_BLOCK_PERCENT_SETTING, CAPACITY_BLOCK_PERCENT_DEFAULT)));
}
/** قرار المنع نفسه — دالة نقية عشان التست يثبت إن تغيير الإعداد بيغيّر السلوك (٩ ديسمبر ٢٠٢٦). */
export function exceedsBlockPercent(total: number, max: number, block: number) {
  return total * 100 > block * max;
}
export function capacityView(used: number, max: number, warn: number) {
  return { used_minutes: used, max_minutes: max, percent: Math.round((used * 1000) / max) / 10, warn_percent: warn, near_limit: used * 100 >= warn * max, at_limit: used >= max };
}

/**
 * تنبيه/منع حد الساعات (CLAUDE.md §٦ teachers + TASKS معيار ٧):
 * - الحدث teacher.nearCapacity بيطلع بس وقت **العبور** (قبل الكتابة تحت نسبة التحذير وبعدها فوقها — M-05/(٦)): التحذير
 *   مبيتكررش غير لما الاستهلاك ينزل تحت النسبة ويرجع يعدّيها. القبل والبعد بيتأكد منهم جوه نفس الـ batch.
 * - عدّى الحد ← ممنوع إلا للإدارة/المالك بمفتاح سبب ثابت (L-02 — مفيش نص حر في audit).
 * `replacing`: الاشتراك اللي بيتقفل في نفس الـ batch (التغيير) — بيتشال من «بعد» بس لو على نفس المدرس.
 */
export async function checkCapacity(ctx: Ctx, teacherId: string, addMinutes: number, replacing: string, input: Input, interactive = true) {
  const t = (await getTeacher(ctx.db, teacherId))!;
  const [before, used] = await Promise.all([usedWeeklyMinutes(ctx.db, teacherId, ''), usedWeeklyMinutes(ctx.db, teacherId, replacing)]);
  const total = used + addMinutes;
  const [warn, block] = [await warnPercent(ctx.db), await blockPercent(ctx.db)];
  ctx.tx.assert(USED_WEEKLY_MINUTES_UNCHANGED_SQL, [teacherId, '', before], 'teacher_capacity_changed');
  ctx.tx.assert(USED_WEEKLY_MINUTES_UNCHANGED_SQL, [teacherId, replacing, used], 'teacher_capacity_changed');
  ctx.tx.assert(TEACHER_MAX_UNCHANGED_SQL, [teacherId, t.max_weekly_minutes], 'teacher_capacity_limit_changed');
  let override: string | null = null;
  if (exceedsBlockPercent(total, t.max_weekly_minutes, block) && total > before) {
    // ٩ ديسمبر ٢٠٢٦ (قرار المالك): السبب مش اختياري. الحساب اللي يقدر يستثني بياخد 400 مربوط بالخانة
    // (عشان الرسالة تظهر تحتها)، واللي مش من حقه يستثني بيفضل ياخد 409 teacher_at_capacity.
    // ٩ ديسمبر ٢٠٢٦ (إصلاح): الرسالة المربوطة بالخانة للشاشة بس. مسار الاستيراد مبياخدش استثناء ومبيملاش خانة،
    // فبيرجع 409 teacher_at_capacity زي ما كان — التستات بتاعة الاستيراد بتعتمد على السبب ده بالظبط.
    const admin = isAdmin(ctx.auth), keyGiven = input.capacity_override_reason_key !== undefined && input.capacity_override_reason_key !== '';
    if (interactive && admin && !keyGiven) {
      throw new ApiError('validation', 'capacity_override_reason_key required when the teacher is at the weekly limit', 'field_required', 'capacity_override_reason_key');
    }
    if (!admin || !keyGiven) {
      throw new BookingError('conflict', `teacher_at_capacity: ${total}/${t.max_weekly_minutes} weekly minutes; only admin can override with capacity_override_reason_key`, 'teacher_at_capacity', 'teacher_at_capacity');
    }
    override = oneOf(input.capacity_override_reason_key, CAPACITY_OVERRIDE_KEYS, 'capacity_override_reason_key');
    // ٩ ديسمبر ٢٠٢٦ (قرار المالك): المفتاح تصنيف والملاحظة هي السبب — الاتنين إجباريين مع بعض.
    if (typeof input.capacity_override_note !== 'string' || input.capacity_override_note.trim() === '') {
      throw new ApiError('validation', 'capacity_override_note required with capacity_override_reason_key', 'field_required', 'capacity_override_note');
    }
  }
  const crossed = before * 100 < warn * t.max_weekly_minutes && total * 100 >= warn * t.max_weekly_minutes;
  const overrideNote = override === null ? null : String(input.capacity_override_note).trim();
  return { view: capacityView(total, t.max_weekly_minutes, warn), override, overrideNote, crossed, max: t.max_weekly_minutes, total };
}

// ---------- الجدول: التحقق والتضارب ----------

interface SchedIn {
  weekday: number;
  start_local: string;
}
export function schedulesInput(v: unknown, perWeek: number): SchedIn[] {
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

export interface Plan {
  childId: string;
  familyId: string;
  teacherId: string;
  pkg: PackageRow;
  tz: string;
  startDate: string;
  /** نهاية الاشتراك (غير شاملة، زي عمود `subscriptions.end_date`): آخر يوم بيتولد فيه حصة هو اليوم اللي قبلها.
   *  null = مفتوح. (D6، ٩ ديسمبر ٢٠٢٦: العمود كان موجود والتوليد بيحترمه، والإنشاء كان بيكتب null بالسالب.) */
  endDate: string | null;
  schedules: SchedIn[];
  /** تغيير: الاشتراك القديم (مواعيده بتتشال من الفحص — بيتقفل في نفس الـ batch). */
  replaces?: SubscriptionRow;
}

/**
 * كل الشروط على جدول جديد — قبل الكتابة (409 واضح) وتاني جوه نفس الـ batch (tx.assert):
 * الكارت نهائي ومش disqualified والطفل تابع له · المدرس نشط ومربوط · الجدول جوه إتاحة المدرس في كل فترات التوقيت ·
 * مفيش تضارب مع جداول المدرس ولا جداول الطفل (أي مدرس) في أي فترة · مفيش تضارب مع تجارب أو حصص متأجلة جاية (لكل تاريخ).
 */
export async function checkPlan(ctx: Ctx, p: Plan) {
  const { db, tx, now } = ctx;
  const family = await getFamily(db, p.familyId);
  if (!family || family.merged_into_id) throw new BookingError('conflict', 'family was merged; reload', 'family_or_child_invalid', 'family_merged');
  if (family.anonymized_at) throw new BookingError('conflict', 'family was anonymized', 'family_or_child_invalid', 'family_anonymized');
  if ((await computeStage(db, p.familyId)).stage_key === 'disqualified') throw new BookingError('conflict', 'family is disqualified', 'family_or_child_invalid', 'family_disqualified');
  // أسرة طلبت وقف التواصل مش بتتحوّل لاشتراك مدفوع. الفحص على السيرفر مش على الشاشة بس،
  // لأن نفس المسار بيتنادى من الاستيراد ومن أي عميل تاني.
  if (family.contact_opt_out === 1) throw new BookingError('conflict', 'family opted out of contact', 'family_or_child_invalid', 'family_contact_stopped');
  tx.assert(CANONICAL_FAMILY_SQL, [p.familyId], 'family_not_canonical');
  tx.assert(CHILD_IN_FAMILY_SQL, [p.childId, p.familyId], 'child_not_in_family');
  tx.assert(NOT_DISQUALIFIED_SQL, [p.familyId], 'family_disqualified');

  const t = await getTeacher(db, p.teacherId);
  if (!t) throw new BookingError('not_found', 'teacher not found', 'teacher_not_bookable', 'teacher_not_linked');
  if (!(await db.prepare(BOOKABLE_TEACHER_SQL).bind(t.id).first())) {
    // QA ٧ ديسمبر: «المدرس مش مفعّل أو مش متاح» كانت رسالة واحدة لـ٣ حالات مختلفة. هنا بنفرّقها بسبب حقيقي واحد لكل حالة.
    const why = await db.prepare(`SELECT t.active AS active, t.deleted_at AS deleted_at,
        (SELECT COUNT(*) FROM users u WHERE u.id = t.user_id AND u.active = 1 AND u.deleted_at IS NULL AND u.role = 'teacher') AS linked,
        (SELECT COUNT(*) FROM teacher_suspensions x WHERE x.user_id = t.user_id AND x.lifted_at IS NULL AND x.deleted_at IS NULL) AS suspended
      FROM teachers t WHERE t.id = ?1`).bind(t.id).first<{ active: number; deleted_at: string | null; linked: number; suspended: number }>();
    const publicReason = why?.suspended ? 'teacher_suspended' : why?.deleted_at !== null ? 'teacher_inactive' : why?.active === 0 ? 'teacher_inactive' : 'teacher_not_linked';
    throw new BookingError('conflict', `teacher is not bookable (${publicReason})`, 'teacher_not_bookable', publicReason);
  }
  tx.assert(BOOKABLE_TEACHER_SQL, [t.id], 'teacher_not_bookable');

  const items: DatedRecurring[] = p.schedules.map((s, i) => ({
    ref: `new:${i}`, weekday: s.weekday, start: s.start_local, minutes: p.pkg.lesson_minutes, tz: p.tz, reserved: (d: string) => d >= p.startDate,
  }));
  const slotRows = await availabilityOf(db, t.id);
  const slots = slotRows.map((s) => fromRange(s.id, s.weekday, s.start_local, s.end_local, s.tz));
  const excl = p.replaces?.id;
  // H-01: اللقطة من نفس الصفوف اللي اتفحصت (مش query تاني).
  const [teacherRec, childRec] = await Promise.all([reservingRecurring(db, { teacherId: t.id }, excl), reservingRecurring(db, { childId: p.childId }, excl)]);
  tx.assert(AVAILABILITY_SNAPSHOT_SQL, [t.id, availabilitySnapshot(slotRows)], 'teacher_availability_changed');
  tx.assert(TEACHER_RESERVING_SNAPSHOT_SQL, [t.id, teacherRec.snapshot], 'teacher_reservations_changed');
  tx.assert(CHILD_RESERVING_SNAPSHOT_SQL, [p.childId, childRec.snapshot], 'child_reservations_changed');
  const zones = [p.tz, ...slots.map((s) => s.tz), ...teacherRec.items.map((r) => r.tz), ...childRec.items.map((r) => r.tz)];
  const fromDate = new Date(Math.max(now.getTime(), zonedToUtc(p.startDate, '00:00', p.tz).getTime()));
  const regimes = offsetRegimes(zones, fromDate);
  // H-02: حوالين كل تغيير توقيت في السنة (±٨ أيام) — كل تاريخ بالتحويل الفعلي (الساعة اللي مش موجودة بتتأخر لقدام، زي التوليد).
  const windows = transitionWindows(zones, fromDate);
  const dstNote = ' (in at least one DST period of the year)';

  if (selfConflicts(items, regimes).length || items.some((it, i) => exactConflicts([it], items.slice(i + 1), windows).length)) {
    throw new BookingError('validation', 'schedule entries overlap each other', 'schedule_conflict', 'schedule_slots_overlap');
  }
  if (outsideAvailability(items, slots, regimes).length || exactAvailabilityMisses(items, slotRows, windows).length) {
    // نفس السبب كان بيغطي حالتين: ميعاد برّه الإتاحة فعلًا، وميعاد جوه الإتاحة بس بتوقيت تاني (فرق توقيت بين الأسرة والمدرس).
    // لو الميعاد بيقع جوه إتاحة المدرس بالساعة بتوقيتها هي، يبقى الفرق توقيت — والرسالة تقول التوقيتين.
    const clock = (v: string) => { const [h, m] = v.split(':').map(Number) as [number, number]; return h * 60 + m; };
    const zoneMiss = items.map((it) => slots.find((sl) => sl.tz !== p.tz && sl.weekday === it.weekday && clock(it.start) >= clock(sl.start) && clock(it.start) + it.minutes <= clock(sl.start) + sl.minutes)).find((x) => x !== undefined);
    if (zoneMiss !== undefined) {
      const tzParams = { family: zoneLabel(p.tz), teacher: zoneLabel(zoneMiss.tz) };
      throw new BookingError('conflict', reasonText('teacher_timezone_mismatch', tzParams), 'teacher_unavailable', 'teacher_timezone_mismatch', tzParams);
    }
    // السبب التالت (قرار 7 ديسمبر 2026): الميعاد جوه الإتاحة في نظام توقيت والميعاد نفسه برّاها في النظام التاني
    // (فرق التوقيت الصيفي بين توقيت الأسرة وتوقيت المدرس) — رسالة مستقلة تقول التوقيتين وخطوة الإصلاح.
    const dstGap = items.some((it) => {
      const insideCount = regimes.filter((o) => outsideAvailability([it], slots, [o]).length === 0).length;
      return insideCount > 0 && insideCount < regimes.length;
    });
    if (dstGap) {
      const teacherTz = slots.find((sl) => sl.tz !== p.tz)?.tz ?? slots[0]?.tz ?? p.tz;
      const tzParams = { family: zoneLabel(p.tz), teacher: zoneLabel(teacherTz) };
      throw new BookingError('conflict', reasonText('teacher_availability_dst_gap', tzParams), 'teacher_unavailable', 'teacher_availability_dst_gap', tzParams);
    }
    throw new BookingError('conflict', `schedule is outside the teacher's availability${dstNote}`, 'teacher_unavailable', 'teacher_outside_availability');
  }
  if (recurringConflicts(items, teacherRec.items, regimes).length || exactConflicts(items, teacherRec.items, windows).length) {
    // تعارض موجود في كل أنظمة التوقيت لوحده = عادي (مالوش علاقة بالتوقيت الصيفي)؛ تعارض في بعضها بس أو جاي من فحص شبابيك التحويل = صيفي.
    const everyRegime = regimes.length > 0 && regimes.every((o) => recurringConflicts(items, teacherRec.items, [o]).length > 0);
    throw new BookingError('conflict', `schedule overlaps another subscription of this teacher${everyRegime ? '' : dstNote}`, 'schedule_conflict', everyRegime ? 'teacher_schedule_clash' : 'teacher_schedule_clash_dst');
  }
  if (recurringConflicts(items, childRec.items, regimes).length || exactConflicts(items, childRec.items, windows).length) {
    throw new BookingError('conflict', 'schedule overlaps another subscription of this child', 'schedule_conflict', 'child_booking_conflict');
  }

  // مواعيد محددة جاية لكل تاريخ لوحده: التجارب + الحصص المتأجلة/التعويض + (M-01) الحصص المتولدة اللي بيدّيها المدرس ده كبديل
  // (الجدول بتاعها عند مدرس تاني، فمش في teacherRec). المتولدة اللي مدرسها هو مدرس اشتراكها اتفحصت فوق مع الجداول.
  const nowIso = now.toISOString();
  const [tTrials, tLessons, cTrials, cLessons] = await Promise.all([
    upcomingBookedTrials(db, t.id, nowIso), upcomingLessons(db, t.id, nowIso), upcomingChildTrials(db, p.childId, nowIso), upcomingChildLessons(db, p.childId, nowIso),
  ]);
  tx.assert(UPCOMING_BOOKED_SNAPSHOT_SQL, [t.id, nowIso, bookedSnapshot(tTrials)], 'teacher_trials_changed');
  tx.assert(UPCOMING_LESSONS_SNAPSHOT_SQL, [t.id, nowIso, lessonsSnapshot(tLessons)], 'teacher_lessons_changed');
  tx.assert(CHILD_UPCOMING_SNAPSHOT_SQL, [p.childId, nowIso, bookedSnapshot(cTrials)], 'child_trials_changed');
  tx.assert(CHILD_UPCOMING_LESSONS_SNAPSHOT_SQL, [p.childId, nowIso, lessonsSnapshot(cLessons)], 'child_lessons_changed');
  // M-09: من الاشتراك القديم (التغيير) بيتشال المتولد بس — المتأجلة والتعويض (من غير schedule_id) بتفضل، فبتتفحص.
  const teacherOneOffs = [...tTrials, ...tLessons.filter((l) => !l.schedule_id || (l.subscription_id !== excl && l.teacher_id !== l.sub_teacher_id))];
  const childOneOffs = [...cTrials, ...cLessons.filter((l) => !l.schedule_id)];
  const hitsOneOff = (list: readonly { starts_at: string; duration_min: number }[]) => list.some((o) => {
    const os = Date.parse(o.starts_at);
    const oe = os + o.duration_min * 60_000;
    return items.some((it) => occurrencesIn(it, os - 26 * 3_600_000, oe).some((x) => x.start < oe && os < x.end));
  });
  // جهة الطفل أهم (قرار ٩ ديسمبر ٢٠٢٦): لو الطفل مشغول الموظف مش هيقدر يتصرف حتى لو المدرس فاضي، فلو الجهتين اتعارضوا الكود هو الطفل.
  if (hitsOneOff(childOneOffs)) throw new BookingError('conflict', 'schedule overlaps an upcoming trial or lesson of this child', 'schedule_conflict', 'child_trial_or_lesson_clash');
  if (hitsOneOff(teacherOneOffs)) throw new BookingError('conflict', 'schedule overlaps an upcoming trial or lesson of this teacher', 'schedule_conflict', 'teacher_trial_or_lesson_clash');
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

export function insertSchedules(tx: Tx, subId: string, p: Plan, at: string): ScheduleRow[] {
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

