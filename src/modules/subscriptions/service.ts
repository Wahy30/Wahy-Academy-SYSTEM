import { GENERATE_BATCH, GENERATE_JOB } from './keys';
// منطق وحدة subscriptions — الكاتب الوحيد لـ packages و subscriptions و schedules و lessons.
// - الاشتراك على مستوى الطفل، بسعر **متنسخ** من price_list وقت الاشتراك (agreed_amount) — تغيير القائمة بعد كده مبيغيرهوش.
// - الجدول متكرر (وقت محلي + IANA): التضارب والاحتواء في الإتاحة بيتفحصوا على كل فترات التوقيت الصيفي في السنة
//   (src/shared/recurring.ts)، والمواعيد المحددة (تجارب، حصص متأجلة) لكل تاريخ لوحده.
// - الحصص بتتولد لأسبوعين قدام (وقت الاشتراك + job يومي) — idempotent: UNIQUE(schedule_id, local_date).
// - «المدرس/الطفل مشغول» من الواجهة المشتركة src/worker/teacher-busy.ts (قبل الكتابة + tx.assert جوه نفس الـ batch).
// - قاعدة الـ race: أي UPDATE بيعتمد على قيمة اتقرت ← tx.expect + `WHERE updated_at = ?`.
// - مفيش مهام هنا (tasks بتعملها من الأحداث). مفيش log لأي بيانات شخصية.
import { REASON_TEXT } from '../../shared/reason-text';
import { normalizedText } from '../../shared/text';
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { CURRENCIES } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { parseLimit } from '../../shared/limit';
import { addDays, CAIRO_TZ, cairoToday, canonicalZone, isIanaZone, isIsoDate, localDate, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time';
import { assertChildFree, assertTeacherFree } from '../../worker/teacher-busy';
import { effectiveScope } from '../../contracts/effective-grants';
import { invoiceMismatches } from '../billing/invoice-mismatch';
import { draftForBackdatedSubscription } from './subscription-invoice';
import { requireEffectiveDate } from './scheduled-changes';
import { backfillPreviewFor } from './backfill';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, familyTimezones, getChildRef, getFamily, nonAnonymizedFamilyIds } from '../families/queries';
import { availabilityOf, BOOKABLE_TEACHER_SQL, expandAvailability, getTeacher, OWN_ACTIVE_TEACHER_SQL, SLOT_UNCHANGED_SQL, teacherDefaultJoinUrls, teacherIdByUser } from '../teachers/queries';
import { CHANGED_BY_PARTY_KEYS, CONFLICT_RESOLVE_ACTIONS, LESSON_STATUS_KEYS, LIST_LIMIT_MAX, NOTE_MAX, hasPhoneLike, validJoinUrl, STOP_REASON_KEYS, SYSTEM_STOP_REASON, SYSTEM_STOP_REASONS, type ChangedByParty } from './keys';
import { currentPrice, currentPrices, getConflict, getPackage, hoursReport, lessonScopeWhere, LESSON_UNCHANGED_SQL, listPackages, PRICE_CURRENT_SQL, schedulesOf, subscriptionScopeWhere, type ConflictRow, SUBSCRIPTION_UNCHANGED_SQL, usedWeeklyMinutes, type LessonRow, type PackageRow, type ScheduleRow, type SubscriptionRow } from './queries';
import { agreedPauseDates, assertPauseSnapshot, endPauseHold, pauseDates, pausePolicy } from './pause-policy';
import { readConfig } from '../../config/read';
import { cancelConflicts, dropFutureLessons } from './lesson-ops';
import { capacityView, checkPlan, fail, oneOf, schedulesInput, warnPercent, type Ctx, type Input, type Plan } from './booking';
import { generate, horizonDays } from './lesson-generation';
import { insertSubscription } from './create-ops';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';
export { exactAvailabilityMisses } from './booking';
export type { Ctx } from './booking';
export { horizonDays, generateBatch } from './lesson-generation';
export type { BatchSeen } from './lesson-generation';

// ---------- تحقق المدخلات ----------

const has = (o: Input, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);
const isTeacherOwn = (auth: Authorization) => auth.scope === 'own' && auth.principal.kind === 'user' && auth.principal.role === 'teacher';
function id(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v) fail(`${field} required`);
  return v as string;
}
const expected = (v: unknown): string => requireExpectedUpdatedAt(v);
function utcInstant(v: unknown, field: string): Date {
  if (typeof v !== 'string') fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime()) || d.toISOString() !== v) fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  if (d.getUTCSeconds() || d.getUTCMilliseconds()) fail(`${field} must be on a whole minute`);
  return d;
}
function note(v: unknown): string | null {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const text = normalizedText(v,'note',NOTE_MAX,false,false);
  if (text && hasPhoneLike(text)) throw new ApiError('validation', 'phone number in note', 'phone_in_note', 'note');
  return text;
}
const party = (v: unknown): ChangedByParty => oneOf(v, CHANGED_BY_PARTY_KEYS, 'changed_by_party');

export async function commit(tx: Tx, ctx?: Pick<Ctx, 'deferCommit'>): Promise<void> {
  // جوه sweep التغييرات المجدولة: الـhook هو اللي بيكومّت، فالدالة مش بتقفل الترانزاكشن في نصه.
  if (ctx?.deferCommit) return;
  try {
    await tx.commit();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/family_closed|family_anonymized/.test(msg)) throw new ApiError('conflict', 'family was merged or anonymized; reload', 'record_gone');
    if (/UNIQUE constraint failed: subscriptions\.replaces_subscription_id/i.test(msg)) throw new ApiError('conflict', 'this subscription was already changed', 'duplicate_record');
    if (/UNIQUE constraint failed: lessons\./i.test(msg)) throw new ApiError('conflict', 'lessons changed at the same time; retry', 'record_changed');
    if (/UNIQUE constraint failed: lesson_conflicts\./i.test(msg)) throw new ApiError('conflict', 'conflicts changed at the same time; retry', 'record_changed');
    throw e;
  }
}

// ---------- العرض ----------

/** قرار ٩ ديسمبر ٢٠٢٦ (قرار المالك): «سعر الباقة السارية» مش فلوس — أي حد بيقدر ينشئ اشتراك لازم يشوفه
 *  عشان يختار. الفلوس الفعلية (agreed_amount، الفواتير، المدفوعات، كشف حساب الأسرة) تفضل على billing.read. */
const canSeePrices = (auth: Authorization) => canSeeMoney(auth) || effectiveScope(auth.principal, 'subscriptions.price') === 'all';

/** الحقول المالية بتتشال من الرد لو الدور مش مسموحله (CLAUDE.md §١١) — agreed_amount للي معاه billing.read بس. */
const canSeeMoney = (auth: Authorization) =>
  effectiveScope(auth.principal,'billing.read')==='all';

function localSide(startIso: string, endIso: string, tz: string) {
  const s = utcToZoned(new Date(startIso), tz);
  const e = utcToZoned(new Date(endIso), tz);
  return { tz, date: s.date, weekday: s.weekday, start: s.time, end: e.time, end_date: e.date };
}

/** L-05: ملاحظات الإيقاف (نص حر شخصي) للإدارة والتنسيق بس (subscriptions.write على الكل) — المدرس والمبيعات والتسويق لأ. */
const canSeeNotes = (auth: Authorization) =>
  effectiveScope(auth.principal,'subscriptions.write')==='all';

/** ٩ ديسمبر ٢٠٢٦ (قرار المالك): الاستثناء على حد الساعات بيتسجل في سجل المراجعة بس، والشاشة كانت مش بتوصله.
 *  القرار: نقرا من السجل وقت العرض بدل عمود جديد — مصدر حقيقة واحد، ومفيش backfill للصفوف القديمة.
 *  الفهرس idx_audit_entity (entity, entity_id) بيخدم الاستعلام ده. */
type CapacityOverrideView = { reason_key: string; note: string | null; by: string | null; at: string };
async function capacityOverrides(db: D1Database, ids: readonly string[]): Promise<Map<string, CapacityOverrideView>> {
  const out = new Map<string, CapacityOverrideView>();
  if (!ids.length) return out;
  const { results } = await db.prepare(
    `SELECT a.entity_id AS id,
            json_extract(a.after_json,'$.capacity_override_reason_key') AS reason_key,
            json_extract(a.after_json,'$.capacity_override_note') AS note,
            COALESCE(u.name, a.actor) AS by_name,
            a.at AS at
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity = 'subscriptions' AND a.action = 'create'
        AND a.entity_id IN (SELECT value FROM json_each(?1))
        AND json_extract(a.after_json,'$.capacity_override_reason_key') IS NOT NULL
      ORDER BY a.at, a.id`,
  ).bind(JSON.stringify(ids)).all<{ id: string; reason_key: string; note: string | null; by_name: string | null; at: string }>();
  for (const r of results) out.set(r.id, { reason_key: r.reason_key, note: r.note ?? null, by: r.by_name ?? null, at: r.at });
  return out;
}

/** L-03: الباقات والجداول لكل القائمة بقراية واحدة (batch) بدل اتنين لكل اشتراك. */
async function subscriptionViews(db: D1Database, auth: Authorization, rows: readonly SubscriptionRow[], now: Date, withOverride = false) {
  if (!rows.length) return [];
  const overrides = withOverride ? await capacityOverrides(db, rows.map(r => r.id)) : new Map<string, CapacityOverrideView>();
  const [[pk, sc], visible] = await Promise.all([db.batch([
    db.prepare('SELECT id, key, lesson_minutes, lessons_per_week, active FROM packages WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...new Set(rows.map((r) => r.package_id))])),
    db.prepare(`SELECT id, subscription_id, weekday, start_local, tz FROM schedules WHERE subscription_id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL
      ORDER BY weekday, start_local, id`).bind(JSON.stringify(rows.map((r) => r.id))),
  ]), nonAnonymizedFamilyIds(db, canSeeNotes(auth) ? rows.map(r => r.family_id) : [])]);
  const pkgs = new Map((pk!.results as PackageRow[]).map((p) => [p.id, p]));
  const scheds = new Map<string, ScheduleRow[]>();
  for (const r of sc!.results as ScheduleRow[]) scheds.set(r.subscription_id, [...(scheds.get(r.subscription_id) ?? []), r]);
  return rows.map((r) => subscriptionView(auth, r, pkgs.get(r.package_id) ?? null, scheds.get(r.id) ?? [], now, visible.has(r.family_id), overrides.get(r.id) ?? null));
}

function subscriptionView(auth: Authorization, s: SubscriptionRow, pkg: PackageRow | null, schedules: readonly ScheduleRow[], now: Date, showNotes: boolean, override: CapacityOverrideView | null = null) {
  // قرار ٧ ديسمبر ٢٠٢٦ (عيب «أقرب موعد»): الموعد الجاي بيتحسب من النهارده بتوقيت القاهرة للعرض ومن start_date،
  // مش من تاريخ بتوقيت جدول الاشتراك (اشتراك نيويورك كان بيطلع مواعيد فاتت) ومش قبل بداية الاشتراك.
  const cairoToday = localDate(now, CAIRO_TZ);
  const from = s.start_date !== null && s.start_date > cairoToday ? s.start_date : cairoToday;
  return {
    id: s.id,
    // ٠٢٠٧ (٩ ديسمبر ٢٠٢٦): الرقم المقروء اللي الأسرة بتتكلم بيه في التليفون. null = صف قديم قبل الترحيل.
    reference: s.reference,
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
    ...(canSeeNotes(auth) ? { stop_note: showNotes ? s.stop_note : null, pause_note: showNotes ? s.pause_note : null } : {}),
    // الاستثناء على حد الساعات: بييجي من سجل المراجعة، وبيظهر بس لو موجود فعلًا.
    ...(override ? { capacity_override: override } : {}),
    replaces_subscription_id: s.replaces_subscription_id,
    schedule_tz: s.schedule_tz,
    lessons_generated_until: s.lessons_generated_until,
    // العرض بتوقيت الجدول + مصر جنب بعض (أقرب ميعاد جاي — الفرق بيتغير مع التوقيت الصيفي).
    schedules: schedules.map((sc) => {
      let d = from;
      while (weekdayOf(d) !== sc.weekday) d = addDays(d, 1);
      // قرار ٧ ديسمبر ٢٠٢٦: اشتراك موقوف/موقوف مؤقتًا أو عدّى end_date مبقاش ليه «موعد جاي» — بيتقال صريح بدل موعد كدّاب.
      if (s.status !== 'active' || (s.end_date !== null && d >= s.end_date)) return { id: sc.id, weekday: sc.weekday, start_local: sc.start_local, tz: sc.tz, next: null };
      const st = zonedToUtc(d, sc.start_local, sc.tz).toISOString();
      const en = new Date(Date.parse(st) + (pkg?.lesson_minutes ?? 0) * 60_000).toISOString();
      return { id: sc.id, weekday: sc.weekday, start_local: sc.start_local, tz: sc.tz, next: { starts_at: st, local: localSide(st, en, sc.tz), cairo: localSide(st, en, CAIRO_TZ) } };
    }),
    created_at: s.created_at,
    updated_at: s.updated_at,
  };
}

/** 0091: رابط الحصة لأصحاب subscriptions.attendance بس (المالك، الإدارة، التنسيق، والمدرس لحصصه — الفلترة بالصفوف في lessonScopeWhere).
 * المبيعات والتسويق مبيشوفوهوش. وكارت متخفي ← مفيش رابط. */
const canSeeJoinUrl = (auth: Authorization) =>
  effectiveScope(auth.principal,'subscriptions.attendance')==='all'||(effectiveScope(auth.principal,'subscriptions.attendance')==='own'&&isTeacherOwn(auth));

async function lessonViews(db: D1Database, auth: Authorization, rows: LessonRow[]) {
  const showLink = canSeeJoinUrl(auth);
  const ids = rows.map(r => r.family_id);
  // القراءات المستقلة بالتوازي (كل واحدة رحلة لـ D1)؛ اسم الطفل بعد ما نعرف الأسر المسموحة.
  const [tz, visible, defaults] = await Promise.all([familyTimezones(db, ids), nonAnonymizedFamilyIds(db, ids), showLink ? teacherDefaultJoinUrls(db, rows.map(r => r.teacher_id)) : Promise.resolve(new Map<string, string>())]);
  // اسم الطفل بس (مش سجل الأسرة) للحصة المسموح بيها؛ المدرس بيعرف يتعرف على الطالب من غير صلاحية families.read. أسرة مخفية الهوية ← مفيش اسم.
  const childNames = new Map<string, string>();
  const subIds = [...new Set(rows.filter((r) => visible.has(r.family_id)).map((r) => r.subscription_id))];
  for (let i = 0; i < subIds.length; i += 90) {
    const part = subIds.slice(i, i + 90);
    const res = await db.prepare(`SELECT s.id AS id, c.name AS name FROM subscriptions s JOIN children c ON c.id = s.child_id WHERE s.id IN (${part.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...part).all<{ id: string; name: string }>();
    for (const r of res.results) childNames.set(r.id, r.name);
  }
  return rows.map((l) => {
    const link = visible.has(l.family_id) ? (l.join_url ?? defaults.get(l.teacher_id) ?? null) : null;
    const ends = new Date(Date.parse(l.starts_at) + l.duration_min * 60_000).toISOString();
    const clientTz = tz.get(l.family_id) ?? null;
    return {
      id: l.id, subscription_id: l.subscription_id, family_id: l.family_id, teacher_id: l.teacher_id, schedule_id: l.schedule_id, local_date: l.local_date,
      starts_at: l.starts_at, ends_at: ends, duration_min: l.duration_min,
      cairo: localSide(l.starts_at, ends, CAIRO_TZ), client: clientTz ? localSide(l.starts_at, ends, clientTz) : null,
      status: l.status, changed_by_party: l.changed_by_party, rescheduled_to_id: l.rescheduled_to_id, makeup_of_id: l.makeup_of_id, note: visible.has(l.family_id) ? l.note : null,
      ...(showLink ? { join_url: link, join_url_source: link === null ? null : l.join_url ? 'lesson' : 'teacher' } : {}),
      child_name: visible.has(l.family_id) ? (childNames.get(l.subscription_id) ?? null) : null,
      updated_at: l.updated_at,
    };
  });
}

async function getSubscriptionScoped(db: D1Database, auth: Authorization, subId: string): Promise<SubscriptionRow> {
  const s = subscriptionScopeWhere(auth);
  const row = await db.prepare(`SELECT * FROM subscriptions WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`).bind(subId, ...s.params).first<SubscriptionRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return row;
}
async function getLessonScoped(db: D1Database, auth: Authorization, lessonId: string): Promise<LessonRow> {
  const s = lessonScopeWhere(auth);
  const row = await db.prepare(`SELECT * FROM lessons WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`).bind(lessonId, ...s.params).first<LessonRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return row;
}

// ---------- القراءة ----------

/** الباقات (المفتاح + المدة)، والأسعار السارية النهارده للي معاه billing.read بس. */
/** قرار المالك 5 ديسمبر 2026: الأدمن يزنق توليد الحصص من غير ما يستنى الـCron (5 الفجر القاهرة).
 *  نفس الـjob بتاع الـCron، وبيمنع طلب تاني وهو شغال — زي daily بالحرف. */
export async function enqueueLessonGeneration(ctx: Ctx): Promise<{ queued: boolean; batch_size: number }> {
  const p = ctx.auth.principal;
  if (!['subscriptions.write','subscriptions.admin'].includes(ctx.auth.permission) || ctx.auth.scope !== 'all' || p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin')) {
    throw new ApiError('forbidden', 'lesson generation can only be queued by an owner or an admin', 'not_permitted');
  }
  const running = await ctx.db.prepare("SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued','running')").bind(GENERATE_JOB).first();
  if (running) return { queued: false, batch_size: GENERATE_BATCH };
  ctx.tx.enqueueJob(GENERATE_JOB, { date: cairoToday(ctx.now) });
  await commit(ctx.tx);
  return { queued: true, batch_size: GENERATE_BATCH };
}

export async function packages(ctx: Ctx) {
  const pk = await listPackages(ctx.db);
  const prices = canSeePrices(ctx.auth) ? await currentPrices(ctx.db, cairoToday(ctx.now)) : null;
  return {
    packages: pk.map((p) => ({
      id: p.id, key: p.key, lesson_minutes: p.lesson_minutes, lessons_per_week: p.lessons_per_week, active: p.active === 1,
      ...(prices ? { prices: prices.filter((x) => x.package_id === p.id).map((x) => ({ id: x.id, currency: x.currency, amount: x.amount, effective_from: x.effective_from })) } : {}),
    })),
  };
}

export async function getOne(ctx: Ctx, subId: string) {
  const s = await getSubscriptionScoped(ctx.db, ctx.auth, subId);
  const subscription = (await subscriptionViews(ctx.db, ctx.auth, [s], ctx.now, true))[0]!;
  // Q51: فاتورة قائمة بمبلغ مختلف عن اتفاق الاشتراك — تنبيه قراءة بس، ومفيش أي حركة فلوس أو تعديل مستند.
  return canSeeMoney(ctx.auth) ? { subscription, invoice_mismatch: await invoiceMismatches(ctx.db, { subscriptionId: s.id }) } : { subscription };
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
  // ٠٢٠٧ (قرار المالك): بحث بالرقم من السيرفر زي بحث الفواتير بالـreference — الموظف بيدوّر بالرقم اللي
  // الأسرة بتقوله في التليفون، مش لازم يفتح القايمة كلها. مطابقة تامة بعد توحيد الشكل (حروف كبيرة ومسافات).
  if (q.reference !== undefined) {
    const ref = String(q.reference).trim().toUpperCase();
    if (!/^SUB\/\d{4}\/\d{5}$/.test(ref)) fail('reference must be SUB/YYYY/NNNNN');
    where.push('reference = ?'), params.push(ref);
  }
  if (q.pause_reservation_state) {
    const state = oneOf(q.pause_reservation_state, ['held', 'released'] as const, 'pause_reservation_state');
    where.push("status = 'paused'", state === 'held' ? 'pause_released_on IS NULL' : 'pause_released_on IS NOT NULL');
  }
  // الإجمالي المطابق للفلتر (من غير المؤشر) — بيتحسب قبل إضافة شرط after، وإلا الرقم بيصغر كل صفحة
  // والموظف يفتكر إن القايمة بتخلص (قاعدة المالك ٨ ديسمبر ٢٠٢٦).
  const filterWhere = where.join(' AND '), filterParams = [...params];
  // صفحات بمؤشر (start_date,id) بنفس ترتيب القايمة: after=<YYYY-MM-DD>|<id>. من غيره السلوك زي ما كان.
  if (q.after !== undefined) {
    const m = /^(\d{4}-\d\d-\d\d)\|([A-Za-z0-9_-]{1,64})$/.exec(q.after);
    if (!m) fail('after must be <start_date>|<id>');
    where.push('(start_date < ? OR (start_date = ? AND id < ?))'), params.push(m![1], m![1], m![2]);
  }
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const limit = parseLimit(q.limit, 100, LIST_LIMIT_MAX);
  const { results } = await ctx.db.prepare(`SELECT * FROM subscriptions WHERE ${where.join(' AND ')} ORDER BY start_date DESC, id DESC LIMIT ?`).bind(...params, limit).all<SubscriptionRow>();
  // بند 4 Dec 2026: الشاشة بتعرف الإجمالي الحقيقي للفلتر الحالي، مش بس عدد المعروض.
  const total = (await ctx.db.prepare(`SELECT COUNT(*) AS n FROM subscriptions WHERE ${filterWhere}`).bind(...filterParams).first<{ n: number }>())?.n ?? 0;
  // المؤشر بيرجع بس لما الصفحة تبقى كاملة: صفحة ناقصة معناها آخر صفحة، ومؤشر عليها بيخلي الموظف يدوس «التالي» على صفحة فاضية.
  const last = results[results.length - 1];
  const next_cursor = results.length === limit && last ? `${last.start_date}|${last.id}` : null;
  return { subscriptions: await subscriptionViews(ctx.db, ctx.auth, results, ctx.now), total, next_cursor };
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
  // إجمالي المطابق للفلتر (من غير المؤشر) — بيتحسب قبل إضافة شرط after.
  const filterWhere = where.join(' AND '), filterParams = [...params];
  // صفحات بمؤشر (starts_at,id) بنفس ترتيب القايمة: after=<ISO starts_at>|<id>. من غيره السلوك زي ما كان.
  // order=desc (شاشة الحصص — طلب أحمد 7 ديسمبر، زي أودو): الأحدث الأول، والمؤشر بيمشي في نفس الاتجاه.
  // من غيره الترتيب تصاعدي زي ما كان (أي مستهلك تاني للـAPI ما اتأثرش).
  if (q.order !== undefined && q.order !== 'desc') fail('order must be desc');
  const desc = q.order === 'desc';
  if (q.after !== undefined) {
    const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\|([A-Za-z0-9_-]{1,64})$/.exec(q.after);
    if (!m) fail('after must be <starts_at>|<id>');
    where.push(desc ? '(starts_at < ? OR (starts_at = ? AND id < ?))' : '(starts_at > ? OR (starts_at = ? AND id > ?))'), params.push(m![1], m![1], m![2]);
  }
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const limit = parseLimit(q.limit, 100, LIST_LIMIT_MAX);
  const { results } = await ctx.db.prepare(`SELECT * FROM lessons WHERE ${where.join(' AND ')} ORDER BY ${desc ? 'starts_at DESC, id DESC' : 'starts_at, id'} LIMIT ?`).bind(...params, limit).all<LessonRow>();
  const total = (await ctx.db.prepare(`SELECT COUNT(*) AS n FROM lessons WHERE ${filterWhere}`).bind(...filterParams).first<{ n: number }>())?.n ?? 0;
  return { lessons: await lessonViews(ctx.db, ctx.auth, results), total };
}

/** حصة واحدة بالمعرّف: نفس صف القايمة بالحرف ونفس نطاق الصلاحية — الرابط المباشر `#/lessons/<id>` بيفتح الحصة. */
export async function getLesson(ctx: Ctx, lessonId: string) {
  const row = await getLessonScoped(ctx.db, ctx.auth, lessonId);
  const [view] = await lessonViews(ctx.db, ctx.auth, [row]);
  return { lesson: view };
}

/** الساعات الشهرية والمضافة والواقفة (subscriptions.aggregate — أرقام مجمعة بس). */
export async function hours(ctx: Ctx, q: Record<string, string | undefined>) {
  if (!q.month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) fail('month must be YYYY-MM (Cairo)');
  return hoursReport(ctx.db, q.month!);
}

// ---------- حد ساعات المدرس ----------

/** ضغط المدرس (لشاشة الحجز: التحذير قبل ما الحد يتعدى). المدرس (own) ← نفسه بس. */
export async function capacity(ctx: Ctx, q: Record<string, string | undefined>) {
  const teacherId = id(q.teacher_id, 'teacher_id');
  const t = await getTeacher(ctx.db, teacherId);
  if (!t) throw new ApiError('not_found', REASON_TEXT.booking_teacher_missing, 'booking_teacher_missing');
  if (isTeacherOwn(ctx.auth) && (await teacherIdByUser(ctx.db, me(ctx.auth)!)) !== teacherId) throw new ApiError('not_found', REASON_TEXT.booking_teacher_missing, 'booking_teacher_missing');
  return { teacher_id: teacherId, ...capacityView(await usedWeeklyMinutes(ctx.db, teacherId), t.max_weekly_minutes, await warnPercent(ctx.db)) };
}

const DROP_WHERE = `subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND schedule_id IS NOT NULL AND starts_at > ?2`;
/** شرط: الحصص المتولدة الجاية للاشتراك ?1 (بعد ?2) هي بالظبط ids ?3 (عددهم ?4). */
const DROP_SET_SQL = `SELECT 1 WHERE (SELECT COUNT(*) FROM lessons WHERE ${DROP_WHERE}) = ?4
  AND (SELECT COUNT(*) FROM lessons WHERE ${DROP_WHERE} AND id IN (SELECT value FROM json_each(?3))) = ?4`;

// ---------- الكتابة: الاشتراك ----------

/**
 * اشتراك جديد لطفل: الباقة + المدرس + الجدول + العملة + تاريخ البداية. السعر بيتنسخ من price_list (الساري يوم البداية)
 * في agreed_amount — تغيير القائمة بعد كده مبيغيرش الاشتراك (Snapshot — CLAUDE.md §٦). مفيش سعر في القائمة ← 409.
 */
/**
 * إدخال اشتراك بتاريخ بداية في الماضي (قرار أحمد 7 ديسمبر 2026): المالك والـadmin بس، بسبب مكتوب إلزامي،
 * والسبب والأيام بيتسجلوا في الـaudit. مفيش توليد حصص أو فواتير تلقائي للمدة السابقة — المولّد بيبدأ من
 * النهاردة أصلًا، والحصص القديمة بتتولد بإجراء منفصل من شاشة الاشتراك عشان مايتعملش شغل محاسبي من غير قرار صريح.
 */
function backdatedEntry(ctx: Ctx, startDate: string, today: string, input: Input) {
  const p = ctx.auth.principal;
  const admin = p.kind === 'user' && (p.role === 'owner' || p.role === 'admin');
  if (!admin) throw new ApiError('validation', 'إدخال اشتراك بتاريخ بداية في الماضي مسموح للمالك أو الأدمن بس. كلّم المالك لو محتاجه.', 'not_permitted', 'start_date');
  const raw = input.backdate_reason;
  if (typeof raw !== 'string' || raw.trim() !== raw || raw.length < 3 || raw.length > 300 || /[\x00-\x1f\x7f]/.test(raw)) {
    throw new ApiError('validation', 'سبب الإدخال بأثر رجعي مطلوب (من 3 لـ300 حرف) عشان يتسجل في السجل. اكتب السبب وبعدها احفظ.', 'field_required', 'backdate_reason');
  }
  void startDate; void today;
}

/** نهاية الاشتراك (D6، ٩ ديسمبر ٢٠٢٦): اختيارية، غير شاملة، ولازم بعد تاريخ البداية.
 *  العمود موجود من أول migration والتوليد بيحترمه — اللي كان ناقص إن الإنشاء بيكتب null والفورم مفيهوش خانة.
 *  `fallback` = القيمة اللي بتتورّث (مسار التغيير بياخد نهاية القديم لو لسه جاية). */
function endDateOf(input: Input, startDate: string, fallback: string | null): string | null {
  if (!has(input, 'end_date')) return fallback;
  const v = input.end_date;
  if (v === null || v === '') return null;
  if (!isIsoDate(v)) throw new ApiError('validation', 'تاريخ النهاية مش تاريخ صحيح. اختاره من التقويم وبعدها احفظ.', 'field_invalid_format', 'end_date');
  if ((v as string) <= startDate) throw new ApiError('validation', 'تاريخ النهاية لازم يكون بعد تاريخ البداية. عدّل التاريخ وبعدها احفظ.', 'field_invalid_format', 'end_date');
  return v as string;
}

/** السعر الساري اللي الإنشاء هيستخدمه — للعرض للعلم بس في فورم الاشتراك (D1، ٩ ديسمبر ٢٠٢٦).
 *  نفس دالة السيرفر (`currentPrice`) بنفس (الباقة، العملة، تاريخ البداية)، فمفيش قاعدة أسعار تانية في الواجهة،
 *  ومفيش تعديل من الفورم: السعر بيتغير من قائمة الأسعار بس (CLAUDE.md §٣).
 *  مين مش شايف فلوس بياخد null — مفيش تسريب مبلغ. */
export async function bookingPrice(ctx: Ctx, q: Record<string, string | undefined>) {
  if (!canSeePrices(ctx.auth)) return { price: null };
  const packageId = id(q.package_id, 'package_id');
  const currency = oneOf(q.currency, CURRENCIES, 'currency');
  const onDate = q.start_date !== undefined && isIsoDate(q.start_date) ? q.start_date : cairoToday(ctx.now);
  const price = await currentPrice(ctx.db, packageId, currency, onDate);
  return price === null
    ? { price: null }
    : { price: { id: price.id, amount: price.amount, currency: price.currency, effective_from: price.effective_from } };
}

export async function create(ctx: Ctx, input: Input) {
  const { db, tx, now } = ctx;
  const child = await getChildRef(db, id(input.child_id, 'child_id'));
  if (!child) throw new ApiError('not_found', REASON_TEXT.booking_child_or_family_missing, 'booking_child_or_family_missing');
  const familyId = await canonicalFamilyId(db, child.family_id);
  if (familyId !== child.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
  const family = await getFamily(db, familyId);
  if (!family) throw new ApiError('not_found', REASON_TEXT.booking_child_or_family_missing, 'booking_child_or_family_missing');
  const pkg = await getPackage(db, id(input.package_id, 'package_id'));
  if (!pkg || pkg.active !== 1) throw new ApiError('not_found', REASON_TEXT.booking_package_missing, 'booking_package_missing');
  const currency = oneOf(input.currency, CURRENCIES, 'currency');
  const startDate = input.start_date === undefined ? cairoToday(now) : (isIsoDate(input.start_date) ? (input.start_date as string) : fail('start_date must be YYYY-MM-DD'));
  const today = cairoToday(now);
  if (startDate < today) backdatedEntry(ctx, startDate, today, input);
  const endDate = endDateOf(input, startDate, null);
  const tzIn = input.tz === undefined ? family.timezone ?? CAIRO_TZ : input.tz;
  if (!isIanaZone(tzIn)) fail('tz must be an IANA zone');
  const p: Plan = {
    childId: child.id, familyId, teacherId: id(input.teacher_id, 'teacher_id'), pkg, tz: canonicalZone(tzIn as string), startDate, endDate,
    schedules: schedulesInput(input.schedules, pkg.lessons_per_week),
  };
  const price = await currentPrice(db, pkg.id, currency, startDate);
  if (!price) throw new ApiError('conflict', REASON_TEXT.price_missing, 'price_missing');
  tx.assert(PRICE_CURRENT_SQL, [price.id, pkg.id, currency, startDate, price.amount], 'price_not_current');
  await checkPlan(ctx, p);
  const { subId, capacity: cap } = await insertSubscription(ctx, p, { priceId: price.id, amount: price.amount, currency }, input);
  tx.emit('subscription.created', { subscriptionId: subId, familyId, childId: child.id });
  await commit(tx);
  // متطلب «أدخل اشتراك جاري» (قرار الأب 7 ديسمبر 2026): بداية ماضية = مسودة فاتورة للفترة اللي بدأت فيها الخدمة.
  // الفشل بيرجع {unavailable, message} صريح — الإنشاء نفسه مبيقعش، ومفيش سكوت.
  // قرار «نضيف معاينة ولا لأ» هنا في الخدمة (مراجعة جيميناي v3)، مش في الـroute.
  const backfill_preview = startDate < today && input.backfill_lessons !== false
    ? await backfillPreviewFor(ctx, subId, startDate, input.backdate_reason)
    : undefined;
  const draftPeriodEnd = periodEndOf(input, startDate);
  const draftDays = Math.round((Date.parse(draftPeriodEnd ?? startDate) - Date.parse(startDate)) / 86_400_000) || 30;
  const invoice_draft = startDate < today && input.create_invoice !== false
    ? await (async () => {
        try {
          const d = await draftForBackdatedSubscription(ctx, { subId, childId: child.id, familyId, currency, amount: price.amount, startDate, serviceAmount: serviceAmountOf(input, price.amount, draftDays), periodEnd: draftPeriodEnd });
          return { draft_id: d.draft_id };
        } catch (e) {
          if (!(e instanceof ApiError)) throw e; // فشل D1/الشبكة ميتحوّلش لـ«مش متاح»
          const code = e.reasonCode ?? 'unexpected';
          // منع صريح (فاتورة صادرة أو مسودة نشطة بتغطي نفس الفترة) برسالة فيها رقمها، مش «مش متاح»،
          // ومعاها معرّف المستند الموجود عشان الشاشة تعرض رابط له (قرار اللجنة 7 ديسمبر 2026).
          if (code === 'duplicate_record') return { blocked: true as const, reason: code, field: e.field ?? null, message: e.message, ...(e.details ? { existing: e.details } : {}) };
          return { unavailable: true as const, reason: code, field: e.field ?? null, message: REASON_TEXT[code] ?? REASON_TEXT.invalid_state };
        }
      })()
    : undefined;
  return { ...(await getOne({ ...ctx, auth: { ...ctx.auth, scope: 'all' } }, subId)), capacity: cap, ...(invoice_draft ? { invoice_draft } : {}), ...(backfill_preview ? { backfill_preview } : {}) };
}

/**
 * حكم دوت 7 ديسمبر 2026: تناسب نص الشهر **بند خدمة بمبلغ** (سطر في الفاتورة بوصف اللي اتباع فعلًا)،
 * مش خصم — الخصم بيقلل سعر، والبند بيوصف خدمة. agreed_amount يفضل مرجع تعاقدي على الاشتراك.
 */
function serviceAmountOf(input: Input, agreedAmount: number, periodDays: number): number | undefined {
  const v = input.service_amount;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new ApiError('validation', 'مبلغ بند الخدمة لازم يكون مبلغ صحيح أكبر من صفر (بالسنت/القرش).', 'field_invalid_format', 'service_amount');
  // مراجعة جيميناي v4: سقف للبند — المبلغ المتفق عليه لكل شهر خدمة (بالتقريب لفوق)، مش رقم مفتوح.
  const max = agreedAmount * Math.max(1, Math.ceil(periodDays / 30));
  if (v > max) throw new ApiError('validation', 'مبلغ بند الخدمة أكبر من المتفق عليه للفترة دي (الحد ' + max + '). راجع المبلغ أو عدّل agreed_amount.', 'field_invalid_format', 'service_amount');
  return v;
}
/** نهاية فترة الفاتورة لو المستخدم اختار مدة أطول من شهر (لازم بعد البداية). */
function periodEndOf(input: Input, startDate: string): string | undefined {
  const v = input.invoice_period_end;
  if (v === undefined || v === null) return undefined;
  if (!isIsoDate(v) || v <= startDate) throw new ApiError('validation', 'نهاية فترة الفاتورة لازم تكون تاريخ بعد تاريخ البداية.', 'field_invalid_format', 'invoice_period_end');
  // سقف المدة زي MAX_BACKFILL_DAYS (مراجعة جيميناي v4): مفيش فترة مفتوحة على البحري.
  const maxEnd = addDays(startDate, 366);
  if ((v as string) > maxEnd) throw new ApiError('validation', 'أقصى مدة لفترة الفاتورة سنة (' + maxEnd + '). قسّمها على أكتر من فاتورة.', 'field_invalid_format', 'invoice_period_end');
  return v as string;
}

async function loadSub(ctx: Ctx, subId: string, input: Input, allowed: readonly SubscriptionRow['status'][], opts?: { fresh?: boolean }) {
  const s = await getSubscriptionScoped(ctx.db, ctx.auth, subId);
  // مسار التغيير المجدول بيقرا الصف دلوقتي، فمفيش نسخة قديمة عند عميل تتحمى بـexpected_updated_at.
  const exp = opts?.fresh ? s.updated_at : expected(input.expected_updated_at);
  if (exp !== s.updated_at) throw new ApiError('conflict', 'subscription changed since you loaded it; reload', 'record_changed');
  if (!allowed.includes(s.status)) throw new ApiError('conflict', `not allowed on a "${s.status}" subscription`, 'invalid_state');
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
/** الأثر لازم يبان إن التغيير كان مجدول من قبل ومين جدوله وامتى — قاري السجل بعدين يفرّق بين تغيير عادي ومجدول. */
function scheduledProvenance(ctx: Ctx): Record<string, string> {
  return ctx.scheduledChange
    ? { scheduled_change_id: ctx.scheduledChange.id, scheduled_by: ctx.scheduledChange.by, scheduled_at: ctx.scheduledChange.at, effective_date: ctx.scheduledChange.effectiveDate }
    : {};
}

export async function change(ctx: Ctx, subId: string, input: Input, returningReleased = false) {
  const { db, tx, now } = ctx;
  const { s: old, exp, at } = await loadSub(ctx, subId, input, returningReleased ? ['paused'] : ['active'], ctx.scheduledChange ? { fresh: true } : undefined);
  if (returningReleased && !old.pause_released_on) throw new ApiError('conflict', 'pause reservation is not released', 'invalid_state');
  if (returningReleased && has(input, 'package_id') && input.package_id !== old.package_id) fail('resume preserves the existing package; change it after returning');
  const familyId = await canonicalFamilyId(db, old.family_id);
  if (familyId !== old.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
  const pkg = has(input, 'package_id') ? await getPackage(db, id(input.package_id, 'package_id')) : await getPackage(db, old.package_id);
  if (!pkg || (pkg.id !== old.package_id && pkg.active !== 1)) throw new ApiError('not_found', REASON_TEXT.booking_package_missing, 'booking_package_missing');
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
  // قرار 7 ديسمبر 2026: تاريخ السريان من الطلب لو موجود (مسار التغيير المجدول)، وإلا النهارده.
  // رفض التاريخ الماضي هنا في السيرفس — أي مستدعي للـAPI بياخد نفس الحكم، مش الفورم بس.
  const requested = input.effective_date === undefined ? null : requireEffectiveDate(input.effective_date, today);
  const effective = requested ?? (old.start_date > today ? old.start_date : today);
  // نهاية الاشتراك بتتورّث من القديم لو لسه جاية (تغيير المدرس/الباقة مش بيمدّد المدة)، وممكن تتغيّر من الطلب.
  const endDate = endDateOf(input, effective, old.end_date !== null && old.end_date > effective ? old.end_date : null);
  const p: Plan = { childId: old.child_id, familyId, teacherId, pkg, tz, startDate: effective, endDate, schedules, replaces: old };
  let money: { priceId: string | null; amount: number; currency: string };
  if (pkg.id === old.package_id) money = { priceId: old.price_list_id, amount: old.agreed_amount, currency: old.currency };
  else {
    const price = await currentPrice(db, pkg.id, old.currency, effective);
    if (!price) throw new ApiError('conflict', REASON_TEXT.price_missing, 'price_missing');
    tx.assert(PRICE_CURRENT_SQL, [price.id, pkg.id, old.currency, effective, price.amount], 'price_not_current');
    money = { priceId: price.id, amount: price.amount, currency: old.currency };
  }
  await checkPlan(ctx, p);
  tx.run(
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, pause_return_date = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [old.id, at, exp, SYSTEM_STOP_REASON, effective],
    { entity: 'subscriptions', entityId: old.id, action: 'change_close', before: { status: old.status }, after: { status: 'stopped', stop_reason_key: SYSTEM_STOP_REASON, end_date: effective, ...scheduledProvenance(ctx) } },
  );
  // (أ-٤) حد التغيير: الحصص `scheduled` المتولدة اللي بتبدأ بعد دلوقتي (= من بداية يوم التغيير بتوقيت الجدول أو بعده) بس.
  // اللي اتعملت/غاب فيها حد/فاتت مبتتلمسش خالص.
  const dropped = (await db
    .prepare(`SELECT id FROM lessons WHERE ${DROP_WHERE}`)
    .bind(old.id, now.toISOString())
    .all<{ id: string }>()).results.map((r) => r.id);
  dropFutureLessons(tx, old.id, now, 'subscription_changed', { generatedOnly: true });
  // H-04: الحصص المستثناة من فحص الجديد = بالظبط اللي الـ UPDATE فوق هيشيلها (لو حصة اتأجلت/اتضافت في النص ← الطلب بيتعاد).
  tx.assert(DROP_SET_SQL, [old.id, now.toISOString(), JSON.stringify(dropped), dropped.length], 'lessons_changed');
  await cancelConflicts(db, tx, old, now, false);
  const { subId: newId, capacity: cap } = await insertSubscription(ctx, p, money, input, dropped);
  if (returningReleased) tx.emit('subscription.resumed', { subscriptionId: newId, familyId, replacesSubscriptionId: old.id });
  else tx.emit('subscription.changed', { subscriptionId: newId, familyId, replacesSubscriptionId: old.id });
  await commit(tx, ctx);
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
  const agreedHold = input.hold_until === undefined || input.hold_until === null ? null
    : isIsoDate(input.hold_until) ? (input.hold_until as string) : fail('hold_until must be YYYY-MM-DD');
  if (agreedHold !== null && agreedHold < addDays(today, 2)) fail('hold_until must be at least two days after today');
  if (agreedHold !== null && agreedHold > addDays(today, 366)) fail('hold_until must be within a year');
  const policy = agreedHold !== null
    ? agreedPauseDates(ctx.now, ret, agreedHold, await readConfig(ctx.db, 'subscription.pause_reminder_days_before'))
    : pauseDates(ctx.now, await pausePolicy(ctx.db));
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
  if (!s.pause_id || !s.pause_hold_until || s.pause_hold_until <= cairoToday(now)) throw new ApiError('conflict', 'pause hold is awaiting initialization or release; reload after the scheduled check', 'pause_hold_pending');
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
  const { s, exp, at } = await loadSub(ctx, subId, input, ['active', 'paused'], ctx.scheduledChange ? { fresh: true } : undefined);
  const today = cairoToday(ctx.now);
  // قرار 7 ديسمبر 2026: الإيقاف بيتاخد بتاريخ سريان من الطلب (مسار التغيير المجدول) — مش مربوط بالنهارده،
  // ومش في الماضي (الرفض في السيرفس).
  const requested = input.effective_date === undefined ? null : requireEffectiveDate(input.effective_date, today);
  const end = requested ?? (s.start_date > today ? s.start_date : today);
  ctx.tx.run(
    `UPDATE subscriptions SET status = 'stopped', stop_reason_key = ?4, end_date = ?5, pause_return_date = NULL, stop_note = ?6, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [s.id, at, exp, reason, end, n],
    { entity: 'subscriptions', entityId: s.id, action: 'stop', before: { status: s.status }, after: { status: 'stopped', stop_reason_key: reason, end_date: end, stop_note: n, ...scheduledProvenance(ctx) } },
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
  if (exp !== l.updated_at) throw new ApiError('conflict', 'lesson changed since you loaded it; reload', 'record_changed');
  if (l.status !== 'scheduled') throw new ApiError('conflict', `not allowed on a "${l.status}" lesson`, 'lesson_state_blocks');
  ctx.tx.expect('lessons', l.id, exp);
  ctx.tx.assert(LESSON_UNCHANGED_SQL, [l.id, l.status, exp]);
  return { l, exp, at: ctx.now.toISOString() };
}

/** الحضور على الحصة نفسها (مفيش جدول attendance): اتعملت / الطالب غاب / المدرس غاب — بعد بداية الحصة بس. */
export async function attendance(ctx: Ctx, lessonId: string, input: Input) {
  const status = oneOf(input.status, ['held', 'student_absent', 'teacher_absent'] as const, 'status');
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (Date.parse(l.starts_at) > ctx.now.getTime()) throw new ApiError('conflict', 'lesson has not started yet', 'lesson_not_started');
  if (isTeacherOwn(ctx.auth)) {
    // المدرس بيسجل حضور حصصه هو بس، والملف نشط ولسه مربوط بحسابه وقت الـ commit.
    const t = await getTeacher(ctx.db, l.teacher_id);
    if (!t || t.active !== 1) throw new ApiError('forbidden', 'teacher profile is inactive', 'teacher_unavailable');
    ctx.tx.assert(OWN_ACTIVE_TEACHER_SQL, [l.teacher_id, me(ctx.auth)]);
  }
  ctx.tx.run(`UPDATE lessons SET status = ?4, note = COALESCE(?5, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, status, n], {
    entity: 'lessons', entityId: l.id, action: 'attendance', before: { status: l.status }, after: { status, note: n },
  });
  if (status === 'held') ctx.tx.emit('lesson.held', { lessonId: l.id, subscriptionId: l.subscription_id, teacherId: l.teacher_id });
  else ctx.tx.emit('lesson.absent', { lessonId: l.id, subscriptionId: l.subscription_id, party: status === 'student_absent' ? 'student' : 'teacher' });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** قرار أحمد ٧ ديسمبر ٢٠٢٦ (بعد موافقته على التصميم): تصحيح حالة حصة اتسجلت غلط.
 *  الحضور بيتسجل من المدرس/التنسيق، لكن التصحيح إداري: subscriptions.attendance بنطاق all بس — المدرس ما يصححش تسجيله بنفسه.
 *  الأثر: الحالة ترجع scheduled، والحضور ومستحقات المدرس بيعيدوا الحساب (بيقرأوا من status)، ومفيش أي صف بيتحذف. */
const CORRECTION_REASONS = ['recorded_by_mistake', 'wrong_lesson', 'duplicate_record', 'wrong_party', 'other'] as const;
export async function correctLessonStatus(ctx: Ctx, lessonId: string, input: Input) {
  if (ctx.auth.permission !== 'subscriptions.attendance' || ctx.auth.scope !== 'all') {
    throw new ApiError('forbidden', 'lesson status correction needs the all-scope attendance permission', 'not_permitted');
  }
  const expectedStatus = oneOf(input.expected_status, ['held', 'student_absent', 'teacher_absent'] as const, 'expected_status');
  oneOf(input.target_status, ['scheduled'] as const, 'target_status');
  const reasonCode = oneOf(input.reason_code, CORRECTION_REASONS, 'reason_code');
  const n = note(input.note);
  if (reasonCode === 'other' && (!n || n.trim().length < 3)) throw new ApiError('validation', 'note is required when reason is other', 'field_invalid_format', 'note');
  const key = typeof input.idempotency_key === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.idempotency_key) ? input.idempotency_key : null;
  if (key === null) throw new ApiError('validation', 'idempotency_key must be a UUID v4', 'field_invalid_format', 'idempotency_key');
  const l = await getLessonScoped(ctx.db, ctx.auth, lessonId);
  // إعادة نفس المفتاح بعد نجاح التصحيح = نفس النتيجة، مش خطأ.
  const replay = await ctx.db.prepare("SELECT 1 FROM audit_log WHERE entity='lessons' AND entity_id=?1 AND action='status_correction' AND json_extract(after_json,'$.idempotency_key')=?2 LIMIT 1").bind(l.id, key).first();
  if (replay && l.status === 'scheduled') return { lesson: (await lessonViews(ctx.db, ctx.auth, [l]))[0] };
  if (l.status !== expectedStatus) throw new ApiError('conflict', 'lesson status changed since you loaded it; reload', 'invalid_state');
  const day = l.local_date ?? l.starts_at.slice(0, 10), month = day.slice(0, 7);
  const locked = await ctx.db.prepare('SELECT 1 FROM ledger_effective_period_locks WHERE period=?1').bind(month).first();
  if (locked) throw new ApiError('conflict', 'accounting period of this lesson is closed', 'period_locked');
  if (l.teacher_id) {
    const payroll = await ctx.db.prepare(`SELECT 1 FROM payroll_history h WHERE h.teacher_id=?1 AND h.status='confirmed'
      AND h.version=(SELECT MAX(x.version) FROM payroll_history x WHERE x.payroll_id=h.payroll_id)
      AND ?2 BETWEEN h.period_start AND h.period_end LIMIT 1`).bind(l.teacher_id, day).first();
    if (payroll) throw new ApiError('conflict', 'teacher payroll for this period is confirmed; void it first', 'invalid_state');
  }
  const at = ctx.now.toISOString();
  ctx.tx.expect('lessons', l.id, l.updated_at);
  ctx.tx.assert(LESSON_UNCHANGED_SQL, [l.id, l.status, l.updated_at]);
  ctx.tx.run(`UPDATE lessons SET status='scheduled', updated_at=?2 WHERE id=?1 AND status=?3`, [l.id, at, l.status], {
    entity: 'lessons', entityId: l.id, action: 'status_correction',
    before: { status: l.status, note: l.note }, after: { status: 'scheduled', reason_code: reasonCode, note: n, idempotency_key: key },
  });
  ctx.tx.emit('lesson.attendance_corrected', { lessonId: l.id, subscriptionId: l.subscription_id, teacherId: l.teacher_id, from: l.status, to: 'scheduled', reasonCode });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** الموعد ده جوه إتاحة المدرس (لكل تاريخ لوحده) + الفترات متغيرتش لحد الـ commit. */
async function assertInAvailability(ctx: Ctx, teacherId: string, start: Date, end: Date) {
  const rows = await availabilityOf(ctx.db, teacherId);
  const tz = rows[0]?.tz ?? CAIRO_TZ;
  const occ = expandAvailability(rows, addDays(localDate(start, tz), -1), 3, null);
  const hit = occ.find((o) => Date.parse(o.starts_at) <= start.getTime() && Date.parse(o.ends_at) >= end.getTime());
  if (!hit) throw new ApiError('conflict', "outside the teacher's availability", 'teacher_unavailable');
  const byId = new Map(rows.map((s) => [s.id, s]));
  for (const sid of hit.slot_ids) ctx.tx.assert(SLOT_UNCHANGED_SQL, [sid, teacherId, byId.get(sid)!.updated_at]);
}

async function assertBookable(ctx: Ctx, teacherId: string) {
  const t = await getTeacher(ctx.db, teacherId);
  if (!t) throw new ApiError('not_found', REASON_TEXT.booking_teacher_missing, 'booking_teacher_missing');
  if (!(await ctx.db.prepare(BOOKABLE_TEACHER_SQL).bind(teacherId).first())) throw new ApiError('conflict', 'teacher is inactive or has no linked active teacher account', 'teacher_not_linked');
  ctx.tx.assert(BOOKABLE_TEACHER_SQL, [teacherId]);
}

/** مدرس بديل للحصة دي بس (teacher_id = اللي هيدّيها فعلًا). البديل نشط، الموعد جوه إتاحته، وفاضي. */
export async function substitute(ctx: Ctx, lessonId: string, input: Input) {
  const teacherId = id(input.teacher_id, 'teacher_id');
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (teacherId === l.teacher_id) fail('teacher_id is already the lesson teacher');
  const start = new Date(l.starts_at);
  if (start.getTime() <= ctx.now.getTime()) throw new ApiError('conflict', 'lesson already started', 'lesson_started');
  const end = new Date(start.getTime() + l.duration_min * 60_000);
  await assertBookable(ctx, teacherId);
  await assertInAvailability(ctx, teacherId, start, end);
  await assertTeacherFree(ctx.db, ctx.tx, teacherId, start, end, { source: 'lessons', id: l.id });
  ctx.tx.run(`UPDATE lessons SET teacher_id = ?4, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, teacherId], {
    entity: 'lessons', entityId: l.id, action: 'substitute', before: { teacher_id: l.teacher_id }, after: { teacher_id: teacherId },
  });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** رابط الحصة (0091): يتحط أو يتغير أو يتشال (null) على حصة لسه scheduled. للي معاه subscriptions.write بس (الـ route). */
export async function setJoinUrl(ctx: Ctx, lessonId: string, input: Input) {
  const raw = input.join_url;
  const url = raw === null || raw === '' ? null : typeof raw === 'string' ? raw.trim() : undefined;
  if (url === undefined || (url !== null && !validJoinUrl(url))) fail('join_url must be an https:// link (max 500 characters) or null');
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if ((l.join_url ?? null) === url) return { lesson: (await lessonViews(ctx.db, ctx.auth, [l]))[0] };
  ctx.tx.run(`UPDATE lessons SET join_url = ?4, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, url], {
    entity: 'lessons', entityId: l.id, action: 'join_url', before: { join_url: l.join_url ?? null }, after: { join_url: url },
  });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/** إلغاء الحصة — `changed_by_party` إجباري (family/teacher/academy): «غيّر مواعيده كتير» بيعد الأسرة بس. */
export async function cancelLesson(ctx: Ctx, lessonId: string, input: Input) {
  const by = party(input.changed_by_party);
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  // م15: بنسجّل وقت الإلغاء ومين لغا على الحصة نفسها — قاعدة الإلغاء المتلخر (ق3) بتتقاس عليهم،
  // و`changed_by_party` لوحده مش وقت وبينتقل مع أي تعديل بعد كده.
  ctx.tx.run(`UPDATE lessons SET status = 'cancelled', changed_by_party = ?4, cancelled_at = ?2, cancelled_by = ?4, note = COALESCE(?5, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [l.id, at, exp, by, n], {
    entity: 'lessons', entityId: l.id, action: 'cancel', before: { status: l.status }, after: { status: 'cancelled', changed_by_party: by, cancelled_at: at, cancelled_by: by, note: n },
  });
  ctx.tx.emit('lesson.cancelled', { lessonId: l.id, subscriptionId: l.subscription_id, changedByParty: by });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(l.id).first<LessonRow>())!]))[0] };
}

/**
 * تأجيل الحصة لميعاد تاني (حصة جديدة بتشاور عليها القديمة: rescheduled_to_id). `changed_by_party` إجباري.
 * الموعد الجديد: في المستقبل، جوه إتاحة المدرس، والمدرس والطفل فاضيين (الواجهة المشتركة — في الاتجاهين مع التجارب).
 */
export async function rescheduleLesson(ctx: Ctx, lessonId: string, input: Input) {
  const by = party(input.changed_by_party);
  const start = utcInstant(input.starts_at, 'starts_at');
  const n = note(input.note);
  const { l, exp, at } = await loadLesson(ctx, lessonId, input);
  if (start.getTime() <= ctx.now.getTime()) fail('starts_at must be in the future');
  const sub = (await ctx.db.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(l.subscription_id).first<SubscriptionRow>())!;
  if (sub.status === 'stopped') throw new ApiError('conflict', 'subscription is stopped', 'invalid_state');
  if (sub.status === 'paused') {
    if (!sub.pause_hold_until || sub.pause_released_on || sub.pause_hold_until <= cairoToday(ctx.now) || (sub.pause_return_date !== null && sub.pause_return_date >= sub.pause_hold_until)) throw new ApiError('conflict', 'subscription has no scheduled return; resume with a valid reservation first', 'resume_needs_reservation');
    assertPauseSnapshot(ctx.tx, sub);
  }
  // اختبار (ج): إيقاف/إيقاف مؤقت في نفس اللحظة ← الاشتراك اتغير ← التأجيل بيترفض كله (والعكس: الإيقاف بيشيل الحصة الجديدة بالـ SQL).
  ctx.tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [sub.id, sub.status, sub.updated_at]);
  const familyId = await canonicalFamilyId(ctx.db, l.family_id);
  if (familyId !== l.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
  ctx.tx.assert(CANONICAL_FAMILY_SQL, [familyId]);
  const teacherId = has(input, 'teacher_id') ? id(input.teacher_id, 'teacher_id') : l.teacher_id;
  const end = new Date(start.getTime() + l.duration_min * 60_000);
  await assertBookable(ctx, teacherId);
  await assertInAvailability(ctx, teacherId, start, end);
  await assertTeacherFree(ctx.db, ctx.tx, teacherId, start, end, { source: 'lessons', id: l.id });
  await assertChildFree(ctx.db, ctx.tx, sub.child_id, start, end, { source: 'lessons', id: l.id });
  const newId = ulid();
  ctx.tx.run(
    // الحصة الجديدة بتتدخل مؤقتًا 'cancelled' (من غير تأثير على التريجر) وبعد ما القديمة تبقى 'rescheduled' بنفعّلها؛ غير كده الحصة المنقولة بتتضارب مع نفسها لو الموعد الجديد متداخل معاها.
    `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, changed_by_party, join_url, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'cancelled', ?10, ?9, ?7, ?8, ?7)`,
    [newId, l.subscription_id, familyId, teacherId, start.toISOString(), l.duration_min, at, ctx.tx.actor, l.join_url ?? null, by],
    { entity: 'lessons', entityId: newId, action: 'create', after: { subscription_id: l.subscription_id, teacher_id: teacherId, starts_at: start.toISOString(), rescheduled_from: l.id } },
  );
  ctx.tx.run(
    `UPDATE lessons SET status = 'rescheduled', changed_by_party = ?4, rescheduled_to_id = ?5, note = COALESCE(?6, note), updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [l.id, at, exp, by, newId, n],
    { entity: 'lessons', entityId: l.id, action: 'reschedule', before: { status: l.status }, after: { status: 'rescheduled', changed_by_party: by, rescheduled_to_id: newId, note: n } },
  );
  // التفعيل مشروط بإن القديمة فعلًا بقت 'rescheduled' ومشاورة على الجديدة؛ وبعده تأكيد للحالة النهائية جوه نفس الـ batch (لو أي حاجة غلط ← rollback كامل مش حصة متكررة أو معلّقة).
  ctx.tx.run(`UPDATE lessons SET status = 'scheduled', changed_by_party = NULL WHERE id = ?1 AND status = 'cancelled' AND EXISTS (SELECT 1 FROM lessons o WHERE o.id = ?2 AND o.status = 'rescheduled' AND o.rescheduled_to_id = ?1)`, [newId, l.id], { entity: 'lessons', entityId: newId, action: 'activate', before: { status: 'cancelled' }, after: { status: 'scheduled' } });
  ctx.tx.assertAfter(`SELECT 1 FROM lessons n JOIN lessons o ON o.rescheduled_to_id = n.id WHERE n.id = ?1 AND n.status = 'scheduled' AND n.deleted_at IS NULL AND o.id = ?2 AND o.status = 'rescheduled' AND (SELECT COUNT(*) FROM lessons x WHERE x.id IN (?1, ?2)) = 2`, [newId, l.id]);
  ctx.tx.emit('lesson.rescheduled', { lessonId: l.id, subscriptionId: l.subscription_id, rescheduledToId: newId, changedByParty: by });
  await commit(ctx.tx);
  return { lesson: (await lessonViews(ctx.db, ctx.auth, [(await ctx.db.prepare('SELECT * FROM lessons WHERE id = ?1').bind(newId).first<LessonRow>())!]))[0] };
}

// ---------- تضارب التوليد (M-03) ----------

function conflictView(c: ConflictRow, showNote: boolean) {
  return {
    id: c.id, subscription_id: c.subscription_id, family_id: c.family_id, schedule_id: c.schedule_id, local_date: c.local_date, teacher_id: c.teacher_id,
    starts_at: c.starts_at, duration_min: c.duration_min, reason_key: c.reason_key, status: c.status, opened_at: c.opened_at,
    resolution_key: c.resolution_key, resolved_lesson_id: c.resolved_lesson_id, resolved_at: c.resolved_at, note: showNote ? c.note : null, updated_at: c.updated_at,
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
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const visible = await nonAnonymizedFamilyIds(ctx.db, results.map(r => r.family_id));
  return { conflicts: results.map(r => conflictView(r, visible.has(r.family_id))) };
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
  if (!c) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const exp = expected(input.expected_updated_at);
  if (exp !== c.updated_at) throw new ApiError('conflict', 'conflict changed since you loaded it; reload', 'record_changed');
  if (c.status !== 'open') throw new ApiError('conflict', `conflict is already ${c.status}`, 'conflict_already_resolved');
  tx.expect('lesson_conflicts', c.id, exp);
  const at = now.toISOString();
  let lessonId: string | null = null;
  if (action !== 'dismiss') {
    const sub = (await db.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(c.subscription_id).first<SubscriptionRow>())!;
    if (sub.status !== 'active') throw new ApiError('conflict', `subscription is ${sub.status}`, 'invalid_state');
    tx.assert(SUBSCRIPTION_UNCHANGED_SQL, [sub.id, sub.status, sub.updated_at]);
    const familyId = await canonicalFamilyId(db, c.family_id);
    if (familyId !== c.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
    tx.assert(CANONICAL_FAMILY_SQL, [familyId]);
    const start = action === 'makeup' ? utcInstant(input.starts_at, 'starts_at') : new Date(c.starts_at);
    if (start.getTime() <= now.getTime()) throw new ApiError(action === 'makeup' ? 'validation' : 'conflict', 'lesson time is in the past', 'invalid_state');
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
  const row = (await getConflict(db, c.id))!;
  return { conflict: conflictView(row, (await nonAnonymizedFamilyIds(db, [row.family_id])).has(row.family_id)) };
}

// ---------- الـ Cron والـ job ----------

/** دفعة توليد (job): اشتراكات حصصها متولدة لأقل من الأفق، بالترتيب بعد الـ cursor. فحص «مشغول» لكل حصة + tx.assert. */

// ---------- الباقات (شاشة الباقات والأسعار — قرار أحمد ٢٩ نوفمبر ٢٠٢٦) ----------
/**
 * تفعيل/إيقاف بيع باقة. المدة وعدد الحصص ثابتين (trigger packages_shape_locked)، والاشتراكات القائمة متتأثرش:
 * الإيقاف بيمنع اشتراك جديد بالباقة دي بس. المالك والإدارة بس (settings.manage).
 */
/**
 * إنشاء باقة جديدة (طلب أحمد 5 ديسمبر: تسجيل أسعار الباقات الحقيقية في السيستم).
 * شكل الباقة القائمة مقفول (trigger packages_shape_locked)، فأي مدة/حصص جديدة = باقة جديدة، والقديمة تتوقف عن البيع.
 * المالك والإدارة بس، وبصلاحية كاملة.
 */
export async function createPackage(ctx: Ctx, input: Input) {
  const p = ctx.auth.principal;
  if (p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin') || ctx.auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const allowed = ['lesson_minutes', 'lessons_per_week', 'active'];
  if (Object.keys(input).some(k => !allowed.includes(k)) || !('lesson_minutes' in input) || !('lessons_per_week' in input)) fail('body must be {lesson_minutes, lessons_per_week, active?}');
  const minutes = input.lesson_minutes, lessons = input.lessons_per_week;
  if (minutes !== 30 && minutes !== 45 && minutes !== 60) fail('lesson_minutes must be 30, 45 or 60');
  if (typeof lessons !== 'number' || !Number.isInteger(lessons) || lessons < 1 || lessons > 7) fail('lessons_per_week must be 1..7');
  if (input.active !== undefined && typeof input.active !== 'boolean') fail('active must be boolean');
  const key = 'm' + minutes + '_w' + lessons;
  if (await ctx.db.prepare('SELECT id FROM packages WHERE key = ?1').bind(key).first<{ id: string }>()) throw new ApiError('conflict', REASON_TEXT.duplicate_record, 'duplicate_record');
  // قرار 5 ديسمبر: الباقة بلا سعر مش باقة — بتتعمل مسودة (active=0) لحد ما يتحط لها سعر، والتفعيل من «تفعيل البيع».
  const id = ulid(), at = ctx.now.toISOString(), active = input.active === true ? 1 : 0;
  ctx.tx.run('INSERT INTO packages(id, key, lesson_minutes, lessons_per_week, active, created_at, created_by, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?6)',
    [id, key, minutes, lessons, active, at, ctx.tx.actor],
    { entity: 'packages', entityId: id, action: 'create', after: { key, lesson_minutes: minutes, lessons_per_week: lessons, active: active === 1 } });
  await commit(ctx.tx);
  return { id, key, lesson_minutes: minutes, lessons_per_week: lessons, active: active === 1, updated_at: at };
}

export async function setPackageActive(ctx: Ctx, id: string, input: Input) {
  const p = ctx.auth.principal;
  if (p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin') || ctx.auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const keys = Object.keys(input);
  if (keys.length !== 2 || !keys.includes('active') || !keys.includes('expected_updated_at')) fail('body must be exactly {active, expected_updated_at}');
  if (typeof input.active !== 'boolean') fail('active must be boolean');
  const row = await ctx.db.prepare('SELECT id, key, active, updated_at FROM packages WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<{ id: string; key: string; active: number; updated_at: string }>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.booking_package_missing, 'booking_package_missing');
  if (input.expected_updated_at !== row.updated_at) throw new ApiError('conflict', 'package changed; reload', 'record_changed');
  const active = input.active ? 1 : 0;
  if (row.active === active) return { id, key: row.key, active: input.active, updated_at: row.updated_at };
  const at = ctx.now.toISOString();
  ctx.tx.expect('packages', id, row.updated_at);
  ctx.tx.run('UPDATE packages SET active = ?2, updated_at = ?3 WHERE id = ?1 AND updated_at = ?4', [id, active, at, row.updated_at],
    { entity: 'packages', entityId: id, action: 'update', before: { active: row.active === 1 }, after: { active: input.active } });
  await commit(ctx.tx);
  return { id, key: row.key, active: input.active, updated_at: at };
}
