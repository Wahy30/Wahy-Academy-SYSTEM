// منطق وحدة trials — الكاتب الوحيد لـ trials.
// - الحجز من الأوقات المتاحة (إتاحة المدرس − المواعيد اللي بتشغله) بلحظات UTC، والعرض بتوقيت مصر + العميل.
// - كل شرط على وحدة تانية بيتفحص قبل الكتابة (رسالة واضحة) وتاني جوه نفس الـ batch بـ tx.assert:
//   الكارت نهائي، الطفل تابع له، الكارت مش disqualified، المدرس نشط ومربوط، فترات الإتاحة متغيرتش، المدرس فاضي.
// - قاعدة الـ race: أي UPDATE بيعتمد على قيمة اتقرت ← tx.expect + `WHERE updated_at = ?`.
// - المهام (التذكيرات، المهلة، العرض، إعادة الحجز) مش هنا — وحدة tasks بتعملها من الأحداث (الكاتب الوحيد لـ tasks).
// مفيش log لأي بيانات شخصية.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { parseLimit } from '../../shared/limit';
import { normalizedMultilineText } from '../../shared/text';
import { addDays, CAIRO_TZ, isIanaZone, isIsoDate, localDate, utcToZoned, zonedToUtc } from '../../shared/time';
import { assertChildFree, assertTeacherFree, busyIntervals } from '../../worker/teacher-busy';
import { settingNumber } from '../core/queries';
import { authorize } from '../../worker/rbac';
import {
  canonicalFamilyId, CANONICAL_FAMILY_SQL, CHILD_IN_FAMILY_SQL, FAMILY_IDS_ASSIGNED_SQL, familyTimezones, getChildRef, getFamily, getFamilyScoped,
} from '../families/queries';
import { CHILD_LEVEL_KEYS } from '../families/keys';
import { computeStage, NOT_DISQUALIFIED_SQL, TRIAL_REOPEN_ALLOWED_SQL } from '../pipeline/queries';
import {
  availabilityOf, BOOKABLE_TEACHER_SQL, expandAvailability, getTeacher, OWN_ACTIVE_TEACHER_SQL, SLOT_UNCHANGED_SQL,
  teacherIdByUser, type Occurrence, type TeacherRow,
} from '../teachers/queries';
import {
  GROUP_LINK_DEADLINE_HOURS_DEFAULT, GROUP_LINK_DEADLINE_HOURS_SETTING, GROUP_LINK_LEAD_MINUTES_DEFAULT, GROUP_LINK_LEAD_MINUTES_SETTING,
  LIST_LIMIT_MAX, SLOTS_DEFAULT_DAYS, SLOTS_MAX_DAYS, TRIAL_MAX_MINUTES, TRIAL_MIN_MINUTES, TRIAL_STATUS_KEYS, type TrialStatus,
} from './keys';
import { groupLinkDeadline, groupStage, isWaitingGroupLink, trialScopeWhere, TRIAL_UNCHANGED_SQL, type TrialRow } from './queries';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';

type Input = Record<string, unknown>;

export interface Ctx {
  db: D1Database;
  tx: Tx;
  auth: Authorization;
  now: Date;
}

// ---------- تحقق المدخلات ----------

const fail = (m: string, field?: string): never => {
  throw new ApiError('validation', m, 'field_invalid_format', field);
};
const has = (o: Input, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const me = (auth: Authorization): string | null => (auth.principal.kind === 'user' ? auth.principal.userId : null);

function id(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v) fail(`${field} required`);
  return v as string;
}

const expected = (v: unknown): string => requireExpectedUpdatedAt(v);

/** لحظة UTC بالشكل الثابت بالظبط (YYYY-MM-DDTHH:MM:SS.sssZ) — المواعيد اللي بتحصل مرة واحدة بتتخزن UTC. */
function utcInstant(v: unknown, field: string): Date {
  if (typeof v !== 'string') fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime()) || d.toISOString() !== v) fail(`${field} must be an ISO UTC time (e.g. 2026-12-01T18:00:00.000Z)`);
  if (d.getUTCSeconds() || d.getUTCMilliseconds()) fail(`${field} must be on a whole minute`);
  return d;
}

function duration(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) < TRIAL_MIN_MINUTES || (v as number) > TRIAL_MAX_MINUTES) {
    fail(`duration_min must be a whole number ${TRIAL_MIN_MINUTES}..${TRIAL_MAX_MINUTES}`);
  }
  return v as number;
}

async function commit(tx: Tx): Promise<void> {
  try {
    await tx.commit();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/family_closed|family_anonymized/.test(msg)) throw new ApiError('conflict', 'family was merged or anonymized; reload', 'record_gone');
    if (/UNIQUE constraint failed: trials\.rescheduled_from_id/i.test(msg)) throw new ApiError('conflict', 'this trial was already rebooked', 'duplicate_record');
    throw e;
  }
}

// ---------- العرض ----------

interface GroupRule {
  hours: number;
  lead: number;
}
async function groupRule(db: D1Database): Promise<GroupRule> {
  const [hours, lead] = await Promise.all([
    settingNumber(db, GROUP_LINK_DEADLINE_HOURS_SETTING, GROUP_LINK_DEADLINE_HOURS_DEFAULT),
    settingNumber(db, GROUP_LINK_LEAD_MINUTES_SETTING, GROUP_LINK_LEAD_MINUTES_DEFAULT),
  ]);
  return { hours, lead };
}

function localSide(startIso: string, endIso: string, tz: string) {
  const s = utcToZoned(new Date(startIso), tz);
  const e = utcToZoned(new Date(endIso), tz);
  return { tz, date: s.date, weekday: s.weekday, start: s.time, end: e.time, end_date: e.date };
}

const endOf = (t: Pick<TrialRow, 'starts_at' | 'duration_min'>) => new Date(Date.parse(t.starts_at) + t.duration_min * 60_000).toISOString();

function trialView(t: TrialRow, rule: GroupRule, clientTz: string | null, hidePlan: boolean, hideReport: boolean, childName: string | null) {
  const ends = endOf(t);
  const waiting = isWaitingGroupLink(t);
  return {
    id: t.id,
    child_id: t.child_id,
    // اسم الطفل لجدول مراجعة الحجوزات (أحمد 1:11 ص) — المعرّف الداخلي مكانه ممنوع.
    child_name: childName,
    family_id: t.family_id,
    teacher_id: t.teacher_id,
    status: t.status,
    starts_at: t.starts_at,
    ends_at: ends,
    duration_min: t.duration_min,
    // العرض دايمًا بتوقيت مصر + توقيت العميل جنب بعض (CLAUDE.md §٧ قاعدة ٥).
    cairo: localSide(t.starts_at, ends, CAIRO_TZ),
    client: clientTz ? localSide(t.starts_at, ends, clientTz) : null,
    rescheduled_from_id: t.rescheduled_from_id,
    // شارة «مستني لينك الجروب» (مشتقة — مش مرحلة) + معاد المهلة.
    waiting_group_link: waiting,
    group_stage: groupStage(t),
    group_link_deadline_at: waiting ? groupLinkDeadline(t, rule.hours, rule.lead) : null,
    group_link_sent_at: t.group_link_sent_at,
    group_joined_at: t.group_joined_at,
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    report: t.report_submitted_at
      ? { level_key: t.report_level, plan: hideReport || hidePlan ? null : t.report_plan, lessons_per_week: t.report_lessons_per_week, submitted_at: t.report_submitted_at }
      : null,
    offer_sent_at: t.offer_sent_at,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}

async function views(db: D1Database, rows: TrialRow[], auth: Authorization) {
  const ids = rows.map(r => r.family_id), p = auth.principal;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const assigned = p.kind === 'user' && p.role === 'sales' && ids.length
    ? new Set((await db.prepare(`SELECT id FROM families WHERE id IN (${FAMILY_IDS_ASSIGNED_SQL}) AND id IN (SELECT value FROM json_each(?))`).bind(p.userId, JSON.stringify([...new Set(ids)])).all<{id:string}>()).results.map(r => r.id))
    : null;
  const [rule, tz] = await Promise.all([groupRule(db), familyTimezones(db, ids)]);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Anonymization marks the entire merged lineage in its own batch. Mask until the trials-owned cleanup completes, including absent family rows.
  const visible = new Set(ids.length ? (await db.prepare('SELECT id FROM families WHERE anonymized_at IS NULL AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...new Set(ids)])).all<{id:string}>()).results.map(r => r.id) : []);
  const names = await childNamesById(db, rows.filter(r => visible.has(r.family_id)).map(r => r.child_id));
  return rows.map(r => trialView(r, rule, tz.get(r.family_id) ?? null, p.kind === 'user' && (p.role === 'marketing' || p.role === 'sales' && !assigned?.has(r.family_id)), !visible.has(r.family_id), p.kind === 'user' && p.role === 'marketing' ? null : names.get(r.child_id) ?? null));
}

/** أسماء الأطفال لصفوف التجارب (مدرس/مبيعات/إدارة) — أسرة مخفية الهوية أو طفل متمسوح ← مفيش اسم. */
async function childNamesById(db: D1Database, childIds: string[]) {
  const out = new Map<string, string>(), ids = [...new Set(childIds)];
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    if (!part.length) continue;
    const res = await db.prepare(`SELECT id, name FROM children WHERE deleted_at IS NULL AND id IN (${part.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...part).all<{ id: string; name: string }>();
    for (const r of res.results) out.set(r.id, r.name);
  }
  return out;
}

/** التجربة لو موجودة وجوه النطاق — وإلا not_found (منفرقش بين «مش موجودة» و«مش بتاعتك»). */
async function getTrialScoped(db: D1Database, auth: Authorization, trialId: string): Promise<TrialRow> {
  const s = trialScopeWhere(auth);
  const row = await db
    .prepare(`SELECT * FROM trials WHERE id = ? AND deleted_at IS NULL AND ${s.sql}`)
    .bind(trialId, ...s.params)
    .first<TrialRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  return row;
}

// ---------- القراءة ----------

export async function getOne(ctx: Ctx, trialId: string) {
  const t = await getTrialScoped(ctx.db, ctx.auth, trialId);
  return { trial: (await views(ctx.db, [t], ctx.auth))[0] };
}

/** القائمة جوه النطاق. فلاتر: teacher_id، family_id، status، from/to (تاريخ بتوقيت القاهرة)، waiting_group_link=true. */
export async function list(ctx: Ctx, q: Record<string, string | undefined>) {
  const s = trialScopeWhere(ctx.auth);
  const where: string[] = ['deleted_at IS NULL', s.sql];
  const params: unknown[] = [...s.params];
  if (q.teacher_id) (where.push('teacher_id = ?'), params.push(q.teacher_id));
  if (q.family_id) (where.push('family_id = ?'), params.push(await canonicalFamilyId(ctx.db, q.family_id)));
  if (q.status) {
    if (!(TRIAL_STATUS_KEYS as readonly string[]).includes(q.status)) fail(`status: one of ${TRIAL_STATUS_KEYS.join(', ')}`);
    where.push('status = ?'), params.push(q.status);
  }
  if (q.waiting_group_link === 'true') where.push("status = 'booked' AND group_joined_at IS NULL");
  for (const [k, op] of [['from', '>='], ['to', '<']] as const) {
    const v = q[k];
    if (v === undefined) continue;
    if (!isIsoDate(v)) fail(`${k} must be YYYY-MM-DD (Cairo)`);
    where.push(`starts_at ${op} ?`), params.push(cairoMidnight(v));
  }
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // order=desc: قايمة التجارب بالأحدث الأول (زي أودو، طلب أحمد 7 ديسمبر). من غيره تصاعدي زي ما كان.
  if (q.order !== undefined && q.order !== 'desc') fail('order must be desc');
  const order = q.order === 'desc' ? 'starts_at DESC, id DESC' : 'starts_at, id';
  const limit = parseLimit(q.limit, 100, LIST_LIMIT_MAX);
  const { results } = await ctx.db
    .prepare(`SELECT * FROM trials WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`)
    .bind(...params, limit)
    .all<TrialRow>();
  return { trials: await views(ctx.db, results, ctx.auth) };
}

/** بداية اليوم ده بتوقيت القاهرة كلحظة UTC (التقارير و«اليوم» بتوقيت القاهرة — CLAUDE.md §١٢). */
const cairoMidnight = (date: string) => zonedToUtc(date, '00:00', CAIRO_TZ).toISOString();

/** المدرس اللي الحجز أو العرض هيبقى عليه — المدرس (own) ← ملفه بس. */
async function teacherFor(ctx: Ctx, teacherId: string): Promise<TeacherRow> {
  const t = await getTeacher(ctx.db, teacherId);
  if (!t) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (ctx.auth.scope === 'own' && ctx.auth.principal.kind === 'user' && ctx.auth.principal.role === 'teacher') {
    if ((await teacherIdByUser(ctx.db, ctx.auth.principal.userId)) !== teacherId) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  }
  return t;
}

/** المدرس نشط ومربوط بحساب نشط بدور مدرس (مراجعة ChatGPT Low) — نفس شرط الـ commit (BOOKABLE_TEACHER_SQL). */
const bookable = async (db: D1Database, teacherId: string) => !!(await db.prepare(BOOKABLE_TEACHER_SQL).bind(teacherId).first());

/**
 * proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
 * المبيعات trials.write = all حاليًا (TASKS.md:96، src/contracts/permissions.ts:124-126). الحارس ده لنطاق own لو اتمنح لاحقًا: الكارت لسه بتاع نفس الشخص وقت الـ commit
 * (مراجعة ChatGPT Low) — لو اتنقل لمسؤول تاني في نص الطلب الـ batch بيترفض. المدرس ليه شرطه (OWN_ACTIVE_TEACHER_SQL).
 */
const FAMILY_ASSIGNED_SQL = 'SELECT 1 FROM families WHERE id = ?1 AND assignee_id = ?2';
function assertOwnFamily(ctx: Ctx, familyId: string) {
  const a = ctx.auth;
  if (a.scope !== 'own' || (a.principal.kind === 'user' && a.principal.role === 'teacher')) return;
  ctx.tx.assert(FAMILY_ASSIGNED_SQL, [familyId, me(a)]);
}

/**
 * منطقة العميل للعرض: client_tz صريحة، أو منطقة الكارت النهائي (family_id) — مراجعة ChatGPT M-04: family_id
 * بصلاحية families.read وفي نطاقها بس (نفس نمط مهمة ٥)؛ المدرس مالوش families.read ← 403 (ميعرفش الأسرة موجودة ولا منطقتها).
 */
async function clientZone(ctx: Ctx, q: { client_tz?: string; family_id?: string }): Promise<string | null> {
  if (q.client_tz && q.family_id) fail('send client_tz or family_id, not both');
  if (q.client_tz) {
    if (!isIanaZone(q.client_tz)) fail('client_tz must be an IANA zone');
    return q.client_tz;
  }
  if (!q.family_id) return null;
  const famAuth = authorize(ctx.auth.principal, 'families.read');
  if (!famAuth) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const f = await getFamilyScoped(ctx.db, famAuth, await canonicalFamilyId(ctx.db, q.family_id));
  return f.timezone;
}

/**
 * الأوقات الفاضية للحجز: إتاحة المدرس (مواعيد فعلية لكل تاريخ) ناقص أي موعد بيشغله (كل مصادر teacher-busy)،
 * والجزء الفاضي لازم يساوي المدة على الأقل. العرض بتوقيت مصر + العميل.
 * `from` + `days` = تواريخ بتوقيت فترات المدرس (زي عرض الإتاحة في مهمة ٥).
 */
export async function slots(ctx: Ctx, q: Record<string, string | undefined>) {
  const teacherId = id(q.teacher_id, 'teacher_id');
  const t = await teacherFor(ctx, teacherId);
  if (!isIsoDate(q.from)) fail('from must be YYYY-MM-DD');
  const days = q.days === undefined ? SLOTS_DEFAULT_DAYS : Number(q.days);
  if (!Number.isInteger(days) || days < 1 || days > SLOTS_MAX_DAYS) fail(`days must be 1..${SLOTS_MAX_DAYS}`);
  const dur = duration(q.duration_min === undefined ? undefined : Number(q.duration_min));
  const clientTz = await clientZone(ctx, q);
  if (!(await bookable(ctx.db, t.id))) return { teacher_id: teacherId, bookable: false, client_tz: clientTz, slots: [] };
  const occ = expandAvailability(await availabilityOf(ctx.db, teacherId), q.from!, days, null);
  const free = await freeWindows(ctx.db, teacherId, occ, dur, ctx.now);
  return {
    teacher_id: teacherId,
    bookable: true,
    duration_min: dur,
    client_tz: clientTz,
    slots: free.map((w) => ({
      starts_at: w.start,
      ends_at: w.end,
      cairo: localSide(w.start, w.end, CAIRO_TZ),
      client: clientTz ? localSide(w.start, w.end, clientTz) : null,
    })),
  };
}

/** الأجزاء الفاضية من مواعيد الإتاحة (بعد دلوقتي) بطول المدة على الأقل. */
async function freeWindows(db: D1Database, teacherId: string, occ: Occurrence[], dur: number, now: Date) {
  if (!occ.length) return [];
  const busy = await busyIntervals(db, teacherId, new Date(occ[0]!.starts_at), new Date(occ[occ.length - 1]!.ends_at));
  const b = busy.map((x) => [Date.parse(x.starts_at), Date.parse(x.ends_at)] as const).sort((x, y) => x[0] - y[0]);
  const out: { start: string; end: string }[] = [];
  for (const o of occ) {
    let cur = Math.max(Date.parse(o.starts_at), Math.ceil(now.getTime() / 60_000) * 60_000);
    const end = Date.parse(o.ends_at);
    for (const [bs, be] of b) {
      if (be <= cur || bs >= end) continue;
      if (bs - cur >= dur * 60_000) out.push({ start: new Date(cur).toISOString(), end: new Date(bs).toISOString() });
      cur = Math.max(cur, be);
    }
    if (end - cur >= dur * 60_000) out.push({ start: new Date(cur).toISOString(), end: new Date(end).toISOString() });
  }
  return out;
}

// ---------- الكتابة: الحجز ----------

interface Placement {
  childId: string;
  familyId: string;
  teacherId: string;
  start: Date;
  durationMin: number;
}

/**
 * كل الشروط اللي على الحجز (جديد أو إعادة حجز). قبل الكتابة (رسالة واضحة) + جوه نفس الـ batch (tx.assert).
 * `excludeTrialId`: التجربة القديمة في التأجيل (وقتها بيفضى مع نفس الـ batch).
 */
async function checkPlacement(ctx: Ctx, p: Placement, excludeTrialId?: string) {
  const { db, tx, now } = ctx;
  const end = new Date(p.start.getTime() + p.durationMin * 60_000);
  if (p.start.getTime() <= now.getTime()) fail('starts_at must be in the future');

  // الكارت: نهائي، مش متخفي، مش disqualified (قرار المالك — مهمة ٦ نقطة ٧).
  const family = await getFamily(db, p.familyId);
  if (!family || family.merged_into_id) throw new ApiError('conflict', 'family was merged; reload', 'record_gone');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // TASKS.md:109 previously reopened lost on booking; protect opt-out without changing ordinary opted-out bookings.
  const stage = (await computeStage(db, p.familyId)).stage_key;
  // ٩ ديسمبر ٢٠٢٦: رجّعنا السبب المخصوص — «الإجراء مش متاح، حدّث الصفحة» نصيحة غلط لمشكلة موافقة/إخفاء.
  if (family.anonymized_at || (stage === 'lost' && family.contact_opt_out !== 0)) throw new ApiError('conflict', 'مينفعش تحجز تجربة للأسرة دي لأن بياناتها اتخفت أو طلبت توقف التواصل معاها. كلّم المالك لو لازم تحجز.', 'invalid_state');
  if (stage === 'disqualified') throw new ApiError('conflict', 'family is disqualified; trials cannot be booked', 'family_disqualified');
  tx.assert(CANONICAL_FAMILY_SQL, [p.familyId]);
  tx.assert(CHILD_IN_FAMILY_SQL, [p.childId, p.familyId]);
  tx.assert(NOT_DISQUALIFIED_SQL, [p.familyId]);
  tx.assert(TRIAL_REOPEN_ALLOWED_SQL, [p.familyId]);
  assertOwnFamily(ctx, p.familyId);

  // المدرس: نشط ومربوط بحساب نشط (مراجعة مهمة ٥) — وقت الـ commit كمان.
  const t = await getTeacher(db, p.teacherId);
  if (!t) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (!(await bookable(db, t.id))) throw new ApiError('conflict', 'teacher is inactive or has no linked active teacher account', 'teacher_not_linked');
  tx.assert(BOOKABLE_TEACHER_SQL, [p.teacherId]);

  // جوه موعد إتاحة واحد (لحظات UTC لكل تاريخ لوحده)، والفترات اللي اتحسب منها متغيرتش لحد الـ commit.
  const slotsRows = await availabilityOf(db, p.teacherId);
  const tzTeacher = slotsRows[0]?.tz ?? CAIRO_TZ;
  const day = localDate(p.start, tzTeacher);
  const occ = expandAvailability(slotsRows, addDays(day, -1), 3, null);
  const hit = occ.find((o) => Date.parse(o.starts_at) <= p.start.getTime() && Date.parse(o.ends_at) >= end.getTime());
  if (!hit) throw new ApiError('conflict', "outside the teacher's availability", 'teacher_unavailable');
  const byId = new Map(slotsRows.map((s) => [s.id, s]));
  for (const sid of hit.slot_ids) tx.assert(SLOT_UNCHANGED_SQL, [sid, p.teacherId, byId.get(sid)!.updated_at]);

  // الطفل نفسه معندوش تجربة تانية ولا حصة متقاطعة (أي مدرس) — [start, end) بلحظات UTC (مهمة ٧: نفس الواجهة المشتركة).
  await assertChildFree(db, tx, p.childId, p.start, end, excludeTrialId ? { source: 'trials', id: excludeTrialId } : undefined);

  // المدرس فاضي (تجارب + حصص + جداول لسه متولدتش — مهمة ٧) — نفس الواجهة المشتركة.
  await assertTeacherFree(db, tx, p.teacherId, p.start, end, excludeTrialId ? { source: 'trials', id: excludeTrialId } : undefined);
}

function insertTrial(ctx: Ctx, p: Placement, rescheduledFromId: string | null): string {
  const { tx, now } = ctx;
  const trialId = ulid();
  const at = now.toISOString();
  const row = {
    child_id: p.childId, family_id: p.familyId, teacher_id: p.teacherId, starts_at: p.start.toISOString(),
    duration_min: p.durationMin, status: 'booked', rescheduled_from_id: rescheduledFromId,
  };
  tx.run(
    `INSERT INTO trials (id, child_id, family_id, teacher_id, starts_at, duration_min, status, rescheduled_from_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'booked', ?7, ?8, ?9, ?8)`,
    [trialId, p.childId, p.familyId, p.teacherId, row.starts_at, p.durationMin, rescheduledFromId, at, tx.actor],
    { entity: 'trials', entityId: trialId, action: 'create', after: row },
  );
  // الحمولة معرفات بس.
  tx.emit('trial.booked', { trialId, familyId: p.familyId, childId: p.childId, teacherId: p.teacherId, startsAt: row.starts_at });
  return trialId;
}

export async function book(ctx: Ctx, input: Input) {
  const { db } = ctx;
  const child = await getChildRef(db, id(input.child_id, 'child_id'));
  if (!child) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const familyId = await canonicalFamilyId(db, child.family_id);
  if (familyId !== child.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Conditional own guard only; current sales trials.write is all (permissions.ts:126; TASKS.md:96).
  const family = ctx.auth.scope === 'own' ? await getFamilyScoped(db,ctx.auth,familyId) : await getFamily(db,familyId);
  if (!family) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const p: Placement = {
    childId: child.id,
    familyId,
    teacherId: id(input.teacher_id, 'teacher_id'),
    start: utcInstant(input.starts_at, 'starts_at'),
    durationMin: duration(input.duration_min),
  };
  await checkPlacement(ctx, p);
  const trialId = insertTrial(ctx, p, null);
  await commit(ctx.tx);
  return getOne({ ...ctx, auth: { ...ctx.auth, scope: 'all' } }, trialId);
}

/**
 * إعادة الحجز: من تجربة محجوزة (تأجيل ← القديمة `rescheduled`) أو محضرتش (← القديمة بتفضل `no_show` للتقارير).
 * التجربة الجديدة بتشاور على القديمة (rescheduled_from_id — مرة واحدة بس، UNIQUE). المدرس والمدة اختياري يتغيروا.
 * الأحداث: trial.rescheduled (القديمة ← الجديدة) + trial.booked (الجديدة — المراحل والتذكيرات زي أي حجز).
 */
export async function rebook(ctx: Ctx, trialId: string, input: Input) {
  const { db, tx, auth, now } = ctx;
  const old = await getTrialScoped(db, auth, trialId);
  const exp = expected(input.expected_updated_at);
  if (exp !== old.updated_at) throw new ApiError('conflict', 'trial changed since you loaded it; reload', 'record_changed');
  if (old.status !== 'booked' && old.status !== 'no_show') throw new ApiError('conflict', `cannot rebook a "${old.status}" trial`, 'trial_state_blocks');
  const familyId = await canonicalFamilyId(db, old.family_id);
  if (familyId !== old.family_id) throw new ApiError('conflict', 'family is being merged; retry', 'record_gone');
  const p: Placement = {
    childId: old.child_id,
    familyId,
    teacherId: has(input, 'teacher_id') ? id(input.teacher_id, 'teacher_id') : old.teacher_id,
    start: utcInstant(input.starts_at, 'starts_at'),
    durationMin: has(input, 'duration_min') ? duration(input.duration_min) : old.duration_min,
  };
  await checkPlacement(ctx, p, old.status === 'booked' ? old.id : undefined);
  const at = now.toISOString();
  tx.expect('trials', old.id, exp);
  if (old.status === 'booked') {
    tx.run(`UPDATE trials SET status = 'rescheduled', updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [old.id, at, exp], {
      entity: 'trials', entityId: old.id, action: 'reschedule', before: { status: 'booked' }, after: { status: 'rescheduled' },
    });
  }
  const newId = insertTrial(ctx, p, old.id);
  tx.emit('trial.rescheduled', { trialId: old.id, familyId, newTrialId: newId });
  await commit(tx);
  return getOne({ ...ctx, auth: { ...auth, scope: 'all' } }, newId);
}

// ---------- الكتابة: الحالة والجروب والتقرير والعرض ----------

/** تعديل بسيط على تجربة: optimistic + الحالة لسه زي ما اتقرت جوه الـ batch. */
async function loadForUpdate(ctx: Ctx, trialId: string, input: Input, allowed: readonly TrialStatus[]) {
  const t = await getTrialScoped(ctx.db, ctx.auth, trialId);
  const exp = expected(input.expected_updated_at);
  if (exp !== t.updated_at) throw new ApiError('conflict', 'trial changed since you loaded it; reload', 'record_changed');
  if (!allowed.includes(t.status)) throw new ApiError('conflict', `not allowed on a "${t.status}" trial`, 'invalid_state');
  ctx.tx.expect('trials', t.id, exp);
  ctx.tx.assert(TRIAL_UNCHANGED_SQL, [t.id, t.status, exp]);
  assertOwnFamily(ctx, t.family_id);
  return { t, exp, at: ctx.now.toISOString() };
}

/** الحضور / عدم الحضور — من «محجوزة» بس، وبعد بداية التجربة. */
export async function attendance(ctx: Ctx, trialId: string, input: Input) {
  const status = input.status;
  if (status !== 'attended' && status !== 'no_show') fail('status: attended or no_show');
  const { t, exp, at } = await loadForUpdate(ctx, trialId, input, ['booked']);
  if (Date.parse(t.starts_at) > ctx.now.getTime()) throw new ApiError('conflict', 'trial has not started yet', 'trial_not_started');
  ctx.tx.run(`UPDATE trials SET status = ?2, updated_at = ?3 WHERE id = ?1 AND updated_at = ?4`, [t.id, status, at, exp], {
    entity: 'trials', entityId: t.id, action: 'attendance', before: { status: t.status }, after: { status },
  });
  if (status === 'attended') ctx.tx.emit('trial.attended', { trialId: t.id, familyId: t.family_id });
  else ctx.tx.emit('trial.noShow', { trialId: t.id, familyId: t.family_id });
  await commit(ctx.tx);
  return getOne(ctx, t.id);
}

/** لينك الجروب اتبعت / الأسرة دخلت الجروب (الشارة بتختفي لما `group_joined`). مرة واحدة لكل واحد. */
export async function group(ctx: Ctx, trialId: string, input: Input) {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  for (const key of ['group_link_sent', 'group_joined']) if (input[key] !== undefined && typeof input[key] !== 'boolean') fail(`${key} must be true/false`);
  const sent = input.group_link_sent === true;
  const joined = input.group_joined === true;
  if (!sent && !joined) fail('send group_link_sent: true and/or group_joined: true');
  const { t, exp, at } = await loadForUpdate(ctx, trialId, input, ['booked']);
  const set: Record<string, string> = {};
  if (sent && !t.group_link_sent_at) set.group_link_sent_at = at;
  if (joined && !t.group_joined_at) {
    set.group_joined_at = at;
    if (!t.group_link_sent_at) set.group_link_sent_at = at; // دخل الجروب ← اللينك وصله أكيد
  }
  const fields = Object.keys(set);
  if (!fields.length) return getOne(ctx, t.id);
  ctx.tx.run(
    `UPDATE trials SET ${fields.map((k, i) => `${k} = ?${i + 4}`).join(', ')}, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`,
    [t.id, at, exp, ...fields.map((k) => set[k])],
    { entity: 'trials', entityId: t.id, action: 'group', after: set },
  );
  if (set.group_joined_at) ctx.tx.emit('trial.groupJoined', { trialId: t.id, familyId: t.family_id });
  await commit(ctx.tx);
  return getOne(ctx, t.id);
}

/**
 * تقرير المدرس (trials.report): لتجربة حضرت بس. المدرس (own) ← تجاربه بس، والملف نشط ولسه مربوط بحسابه
 * وقت الـ commit (زي إتاحته في مهمة ٥). أول تقرير ← trial.reportReady.
 */
export async function report(ctx: Ctx, trialId: string, input: Input) {
  const level = input.level_key;
  if (!(CHILD_LEVEL_KEYS as readonly unknown[]).includes(level)) fail(`level_key: one of ${CHILD_LEVEL_KEYS.join(', ')}`);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const plan = normalizedMultilineText(input.plan,'plan',2000);
  const lpw = input.lessons_per_week;
  if (!Number.isInteger(lpw) || (lpw as number) < 1 || (lpw as number) > 7) fail('lessons_per_week must be 1..7');
  const { t, exp, at } = await loadForUpdate(ctx, trialId, input, ['attended']);
  if (ctx.auth.scope === 'own') {
    // مراجعة PR #7: العرض اتبنى على التقرير ← بعد offer_sent_at المدرس ميعدّلش (الإدارة والمالك بس — trials.report all).
    if (t.offer_sent_at) throw new ApiError('conflict', 'offer already sent; the report can only be changed by admin', 'report_already_sent');
    const teacher = await getTeacher(ctx.db, t.teacher_id);
    if (!teacher || teacher.active !== 1) throw new ApiError('forbidden', 'teacher profile is inactive', 'teacher_unavailable');
    ctx.tx.assert(OWN_ACTIVE_TEACHER_SQL, [t.teacher_id, me(ctx.auth)]);
  }
  // (TRIAL_UNCHANGED_SQL في loadForUpdate بيضمن إن offer_sent_at متغيرش بين الفحص والـ commit — أي تعديل بيغير updated_at.)
  const first = !t.report_submitted_at;
  ctx.tx.run(
    `UPDATE trials SET report_level = ?4, report_plan = ?5, report_lessons_per_week = ?6, report_submitted_at = COALESCE(report_submitted_at, ?2), updated_at = ?2
     WHERE id = ?1 AND updated_at = ?3`,
    [t.id, at, exp, level, plan, lpw],
    {
      entity: 'trials', entityId: t.id, action: 'report',
      before: first ? null : { report_level: t.report_level, report_plan: t.report_plan, report_lessons_per_week: t.report_lessons_per_week },
      after: { report_level: level, report_plan: plan, report_lessons_per_week: lpw },
    },
  );
  if (first) ctx.tx.emit('trial.reportReady', { trialId: t.id, familyId: t.family_id });
  await commit(ctx.tx);
  return getOne(ctx, t.id);
}

/** إلغاء تجربة محجوزة (وقتها بيفضى). trial.cancelled ← tasks بتلغي التذكيرات ومهلة الجروب المتبقية. */
export async function cancel(ctx: Ctx, trialId: string, input: Input) {
  const { t, exp, at } = await loadForUpdate(ctx, trialId, input, ['booked']);
  ctx.tx.run(`UPDATE trials SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [t.id, at, exp], {
    entity: 'trials', entityId: t.id, action: 'cancel', before: { status: 'booked' }, after: { status: 'cancelled' },
  });
  ctx.tx.emit('trial.cancelled', { trialId: t.id, familyId: t.family_id });
  await commit(ctx.tx);
  return getOne(ctx, t.id);
}

/** العرض اتبعت للأسرة (بعد تجربة حضرت). مرة واحدة ← trial.offerSent (tasks بتقفل مهمة العرض). pipeline بتقدّم الكارت من نفس الحدث (P1-T04-05)، من غير إعادة فتح lost/disqualified. proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */
export async function offer(ctx: Ctx, trialId: string, input: Input) {
  const { t, exp, at } = await loadForUpdate(ctx, trialId, input, ['attended']);
  if (t.offer_sent_at) return getOne(ctx, t.id);
  ctx.tx.run(`UPDATE trials SET offer_sent_at = ?2, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3`, [t.id, at, exp], {
    entity: 'trials', entityId: t.id, action: 'offer', after: { offer_sent_at: at },
  });
  ctx.tx.emit('trial.offerSent', { trialId: t.id, familyId: t.family_id });
  await commit(ctx.tx);
  return getOne(ctx, t.id);
}
