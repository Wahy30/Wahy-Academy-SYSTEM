// الأحداث اللي وحدة tasks بتسمعها (مهمة ٦: التجارب). كل handler idempotent: event_handlers_done + dedupe_key UNIQUE.
// حدث متأخر أو متعاد: بيقرا حالة التجربة الحالية (trials/queries) — مبيعملش تذكير لتجربة مبقتش محجوزة.
import type { EventHandler, HandlerCtx, PeriodicHook } from '../../contracts/module';
import { CAIRO_TZ, cairoToday, zonedToUtc } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { settingNumber } from '../core/queries';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, getFamily, isOptedOut, mergePath } from '../families/queries';
import {
  GROUP_LINK_DEADLINE_HOURS_DEFAULT, GROUP_LINK_DEADLINE_HOURS_SETTING, GROUP_LINK_LEAD_MINUTES_DEFAULT, GROUP_LINK_LEAD_MINUTES_SETTING,
} from '../trials/keys';
import {
  getTrial, groupLinkDeadline, groupLinkOverdue, TRIAL_GROUP_PENDING_SQL, TRIAL_OFFER_PENDING_SQL, TRIAL_REBOOK_PENDING_SQL,
  TRIAL_UNCHANGED_SQL, type TrialRow,
} from '../trials/queries';
import { CONFLICT_OPEN_SQL, capacityWarnPercent, getConflict, TEACHER_NEAR_CAPACITY_SQL } from '../subscriptions/queries';
import { GROUP_LINK_SCAN_LIMIT, lessonConflictKey, nearCapacityKey, REMINDER_OFFSETS_MIN, teacherReassignKey, trialTaskKeys } from './keys';
import { taskExistsSql } from './queries';
import { computeStage } from '../pipeline/queries';
import { cancelContactTasks, cancelOpenTasks, completeOpenTasks, createTask, hasOpenTeacherTask, NO_OPEN_TEACHER_TASK_SQL, NO_OPEN_FAMILY_FOLLOWUP_SQL } from './service';
import { assertFollowupEligible, cancelConvertedFollowups } from './followup-cadence';

const REDACTED = '[REDACTED]';

// N1 privacy lifecycle only; no scheduling or sending. Keep terminal history intact.
async function cancelFamilyNotifications(db:D1Database,tx:HandlerCtx['tx'],id:string,now:Date,action:'anonymize'|'opt_out'){
  const where=`family_id IN ${FAMILY_AND_MERGED_SQL} AND status IN ('pending','leased')`;
  const n=await db.prepare(`SELECT COUNT(*) AS n FROM notification_queue WHERE ${where}`).bind(id).first<{n:number}>();
  if(!n?.n)return;
  if(action==='opt_out')tx.assert('SELECT 1 FROM families WHERE id=?1 AND contact_opt_out=1',[id]);
  tx.run(`UPDATE notification_queue SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=?2 WHERE ${where}`,[id,now.toISOString()],{entity:'notification_queue',entityId:id,action,after:{cancelled_open:true}});
}

async function groupRule(db: D1Database) {
  const [hours, lead] = await Promise.all([
    settingNumber(db, GROUP_LINK_DEADLINE_HOURS_SETTING, GROUP_LINK_DEADLINE_HOURS_DEFAULT),
    settingNumber(db, GROUP_LINK_LEAD_MINUTES_SETTING, GROUP_LINK_LEAD_MINUTES_DEFAULT),
  ]);
  return { hours, lead };
}

/** الكارت النهائي ومسؤوله (المهام بتروح لمسؤول الكارت — قرار نقطة ٤). */
async function familyOf(db: D1Database, familyId: string) {
  const id = await canonicalFamilyId(db, familyId);
  const f = await getFamily(db, id);
  return { id, assigneeId: f?.assignee_id ?? null, optedOut: await isOptedOut(db, id) };
}

/** الشرط لسه صحيح دلوقتي؟ (حالة التجربة الحالية) — ولو آه بيتكرر بـ tx.assert وقت الـ commit. */
async function stillPending(ctx: HandlerCtx, sql: string, trialId: string): Promise<boolean> {
  if (!(await ctx.env.DB.prepare(sql).bind(trialId).first())) return false;
  ctx.tx.assert(sql, [trialId]);
  return true;
}

async function groupLinkTask(ctx: HandlerCtx, t: Pick<TrialRow, 'id' | 'family_id' | 'starts_at' | 'created_at'>, dueAt: string) {
  // الأسرة دخلت الجروب أو التجربة اتلغت/اتأجلت بعد المسح (أو في نفس اللحظة) ← مفيش مهمة.
  if (!(await stillPending(ctx, TRIAL_GROUP_PENDING_SQL, t.id))) return;
  const fam = await familyOf(ctx.env.DB, t.family_id);
  await createTask(ctx.env.DB, ctx.tx, {
    scope: 'family', familyId: fam.id, typeKey: 'group_link_timeout', dueAt, assigneeId: fam.assigneeId, dedupeKey: trialTaskKeys(t.id).groupLink,
    contact: true,
  }, ctx.now);
}

/**
 * تجربة اتحجزت: تذكير ٢٤ ساعة + ساعة (اللي معاده لسه مجاش بس). لو مهلة الجروب عدّت وقت الحجز نفسه
 * (حجز قريب من بداية التجربة) ← مهمة الجروب فورًا من هنا (مراجعة ChatGPT ٣)، وإلا الـ Cron كل ٥ دقايق.
 * opt-out ← مفيش ولا مهمة (التذكير ومهلة الجروب تواصل مع الأسرة — قرار مراجعة PR #7، CLAUDE.md §٧ قاعدة ٨).
 * M-03: التجربة لازم تفضل booked ومتغيرتش لحد الـ commit (tx.assert) — لو اتلغت/اتأجلت في نفس اللحظة الـ batch
 * بيترفض والـ handler بيتعاد على الحالة الحالية (ومبيعملش تذكيرات لتجربة مبقتش محجوزة).
 */
export const onTrialBooked: EventHandler<'trial.booked'> = async (event, ctx) => {
  const { env, now } = ctx;
  const t = await getTrial(env.DB, event.payload.trialId);
  if (!t || t.status !== 'booked') return;
  const fam = await familyOf(env.DB, t.family_id);
  if (fam.optedOut) return;
  ctx.tx.assert(TRIAL_UNCHANGED_SQL, [t.id, 'booked', t.updated_at]);
  const keys = trialTaskKeys(t.id);
  const start = Date.parse(t.starts_at);
  for (const k of ['reminder24h', 'reminder1h'] as const) {
    const due = start - REMINDER_OFFSETS_MIN[k] * 60_000;
    if (due <= now.getTime()) continue;
    await createTask(env.DB, ctx.tx, {
      scope: 'family', familyId: fam.id, typeKey: 'trial_reminder', suffix: k === 'reminder24h' ? '٢٤ ساعة' : 'ساعة',
      dueAt: new Date(due).toISOString(), assigneeId: fam.assigneeId, dedupeKey: keys[k], contact: true,
    }, now);
  }
  if (!t.group_joined_at) {
    const rule = await groupRule(env.DB);
    const deadline = groupLinkDeadline(t, rule.hours, rule.lead);
    if (Date.parse(deadline) <= now.getTime()) await groupLinkTask(ctx, t, deadline);
  }
};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Listen to the actual lost → trial_booked transition, not every booking; the stage batch has already committed.
export const onTrialReopened: EventHandler<'family.stageChanged'> = async (event, ctx) => {
  if (event.emittedBy !== 'handler:pipeline.onTrialBooked' || event.payload.from !== 'lost' || event.payload.to !== 'trial_booked') return;
  const { env, tx, now } = ctx;
  const fam = await familyOf(env.DB, event.payload.familyId);
  if (fam.optedOut) return;
  const cur = await computeStage(env.DB, fam.id);
  if (cur.stage_key === 'lost' || cur.stage_key === 'disqualified') return;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (!await assertFollowupEligible(ctx, fam.id)) return;
  if (!await env.DB.prepare(NO_OPEN_FAMILY_FOLLOWUP_SQL).bind(fam.id).first()) return;
  tx.assert(NO_OPEN_FAMILY_FOLLOWUP_SQL, [fam.id]);
  await createTask(env.DB, tx, { scope: 'family', familyId: fam.id, typeKey: 'followup', dueAt: now.toISOString(), assigneeId: fam.assigneeId, dedupeKey: `trial_reopen:${event.id}`, contact: true }, now);
};

const pending = (trialId: string) => {
  const k = trialTaskKeys(trialId);
  return [k.reminder24h, k.reminder1h, k.groupLink];
};

/**
 * اتأجلت أو اتعاد حجزها ← تذكيرات ومهلة القديمة بتتلغي (الجديدة ليها trial.booked بتاعها)،
 * ومهمة «إعادة حجز» بتاعة القديمة (لو كانت no_show) اتعملت فعلًا ← done (مراجعة PR #7).
 */
export const onTrialRescheduled: EventHandler<'trial.rescheduled'> = async (event, { tx, now }) => {
  cancelOpenTasks(tx, pending(event.payload.trialId), 'trial_rescheduled', now);
  completeOpenTasks(tx, [trialTaskKeys(event.payload.trialId).rebook], 'trial_rebooked', now);
};

/** الأسرة دخلت الجروب ← مهمة مهلة الجروب (لو طلعت) اتقفلت done. */
export const onTrialGroupJoined: EventHandler<'trial.groupJoined'> = async (event, { tx, now }) => {
  completeOpenTasks(tx, [trialTaskKeys(event.payload.trialId).groupLink], 'group_joined', now);
};

/** العرض اتبعت ← مهمة العرض اتقفلت done. */
export const onTrialOfferSent: EventHandler<'trial.offerSent'> = async (event, { tx, now }) => {
  completeOpenTasks(tx, [trialTaskKeys(event.payload.trialId).offer], 'offer_sent', now);
};

export const onTrialCancelled: EventHandler<'trial.cancelled'> = async (event, { tx, now }) => {
  cancelOpenTasks(tx, pending(event.payload.trialId), 'trial_cancelled', now);
};

/** آخر اليوم بتوقيت القاهرة (٢٣:٥٩) لليوم ده. */
const endOfCairoDay = (at: Date) => zonedToUtc(cairoToday(at), '23:59', CAIRO_TZ).toISOString();

/**
 * حضرت ← التذكيرات المتبقية بتتلغي + مهمة «ابعت العرض» آخر يوم التجربة بتوقيت القاهرة
 * (الحضور اتسجل متأخر ← المعاد عدّى فالمهمة بتظهر متأخرة فورًا). opt-out ← مفيش عرض (متابعة).
 */
export const onTrialAttended: EventHandler<'trial.attended'> = async (event, ctx) => {
  const { env, tx, now } = ctx;
  cancelOpenTasks(tx, pending(event.payload.trialId), 'trial_attended', now);
  const t = await getTrial(env.DB, event.payload.trialId);
  if (!t || t.status !== 'attended') return;
  const fam = await familyOf(env.DB, t.family_id);
  if (fam.optedOut) return;
  if (!(await stillPending(ctx, TRIAL_OFFER_PENDING_SQL, t.id))) return; // العرض اتبعت قبل ما الحدث يتعالج
  await createTask(env.DB, tx, {
    scope: 'family', familyId: fam.id, typeKey: 'trial_offer', dueAt: endOfCairoDay(new Date(t.starts_at)), assigneeId: fam.assigneeId,
    dedupeKey: trialTaskKeys(t.id).offer, contact: true,
  }, now);
};

/** محضرتش ← التذكيرات المتبقية بتتلغي + مهمة «إعادة حجز» دلوقتي. opt-out ← مفيش (متابعة). */
export const onTrialNoShow: EventHandler<'trial.noShow'> = async (event, ctx) => {
  const { env, tx, now } = ctx;
  cancelOpenTasks(tx, pending(event.payload.trialId), 'trial_no_show', now);
  const t = await getTrial(env.DB, event.payload.trialId);
  if (!t || t.status !== 'no_show') return;
  const fam = await familyOf(env.DB, t.family_id);
  if (fam.optedOut) return;
  if (!(await stillPending(ctx, TRIAL_REBOOK_PENDING_SQL, t.id))) return; // اتحجزت تجربة بديلة قبل ما الحدث يتعالج
  await createTask(env.DB, tx, {
    scope: 'family', familyId: fam.id, typeKey: 'rebook_trial', dueAt: now.toISOString(), assigneeId: fam.assigneeId,
    dedupeKey: trialTaskKeys(t.id).rebook, contact: true,
  }, now);
};

/**
 * كل ٥ دقايق: تجارب عدّت مهلة الجروب ومتعملهاش مهمة ← مهمة واحدة بس لكل تجربة (dedupe_key).
 * المهمة معادها = المهلة نفسها (اللحظة اللي عدّت فيها).
 */
export const groupLinkCheck: PeriodicHook = async (ctx) => {
  const db = ctx.env.DB;
  const rule = await groupRule(db);
  // opt-out / متخفي ← مفيش مهمة أصلًا، فبيتشالوا من المسح عشان ميسدوش الـ LIMIT كل ٥ دقايق.
  const exclude = `NOT ${taskExistsSql(`'group_link_timeout:' || trials.id`)}
    AND EXISTS (SELECT 1 FROM families f WHERE f.id = trials.family_id AND f.contact_opt_out = 0 AND f.anonymized_at IS NULL)`;
  const rows = await groupLinkOverdue(db, ctx.now, rule.hours, rule.lead, GROUP_LINK_SCAN_LIMIT, exclude);
  for (const t of rows) await groupLinkTask(ctx, t, groupLinkDeadline(t, rule.hours, rule.lead));
};

/** دمج كارتين: مهام source بتتنقل للكارت النهائي الحالي (mergePath) — tx.assert إنه لسه نهائي. */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1').bind(S).first<{ n: number }>();
  const queued = await env.DB.prepare('SELECT COUNT(*) AS n FROM notification_queue WHERE family_id = ?1').bind(S).first<{ n: number }>();
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  await cancelConvertedFollowups({env,tx,now},final);
  if (!n?.n && !queued?.n) return;
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  if (n?.n) tx.run(`UPDATE tasks SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1`, [S, final, now.toISOString()], {
    entity: 'tasks', entityId: final, action: 'merge', after: { source_family_id: S, rows: n.n },
  });
  if (queued?.n) {
    // Resolve eligibility in the same SQL write (not a stale preflight). Terminal delivery facts remain unchanged.
    const cancel = "status IN ('pending','leased') AND EXISTS (SELECT 1 FROM families WHERE id=?2 AND (anonymized_at IS NOT NULL OR contact_opt_out=1))";
    tx.run(`UPDATE notification_queue SET family_id=?2,updated_at=?3,status=CASE WHEN ${cancel} THEN 'cancelled' ELSE status END,lease_until=CASE WHEN ${cancel} THEN NULL ELSE lease_until END,lease_token=CASE WHEN ${cancel} THEN NULL ELSE lease_token END WHERE family_id=?1`,[S,final,now.toISOString()],{entity:'notification_queue',entityId:final,action:'merge',after:{source_family_id:S,rows:queued.n}});
  }
};

/**
 * إخفاء الهوية: عنوان المهمة (نص) بيتمسح على الكارت وكل الكروت اللي اتدمجت فيه، والمهام المفتوحة بتتلغي
 * (مراجعة ChatGPT M-05 — مفيش شغل مفتوح على أسرة اتمسحت). trigger 0015 بيمنع عنوان حقيقي أو مهمة جديدة عليها.
 * (families بتمسح العنوان كمان inline في redactRelated قبل مسح الأرقام — بيفضل احتياط.)
 */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  tx.run(
    `UPDATE tasks SET title = '${REDACTED}', status = CASE WHEN status = 'open' THEN 'cancelled' ELSE status END, updated_at = ?2
     WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND (title <> '${REDACTED}' OR status = 'open')`,
    [event.payload.familyId, now.toISOString()],
    { entity: 'tasks', entityId: event.payload.familyId, action: 'anonymize', after: { cleared: ['title'], cancelled_open: true } },
  );
  await cancelFamilyNotifications(env.DB,tx,event.payload.familyId,now,'anonymize');
};

/**
 * opt-out بعد ما المهام اتعملت (backlog مهمة ٦ — ⛔ قبل الإنتاج): مهام التواصل المفتوحة بتتلغي. لو الأسرة رجعت (opt-in)
 * قبل ما الحدث يتعالج ← مفيش حاجة. الكارت النهائي (لو اتدمج) + كل الكروت اللي اتدمجت فيه.
 */
export const onFamilyUpdated: EventHandler<'family.updated'> = async (event, { env, tx, now }) => {
  if (!event.payload.fields.includes('contact_opt_out')) return;
  const id = await canonicalFamilyId(env.DB, event.payload.familyId);
  if (!(await isOptedOut(env.DB, id))) return;
  cancelContactTasks(tx, id, now);
  // Recheck opt-out in the same batch (an opt-in may race a delayed event).
  await cancelFamilyNotifications(env.DB,tx,id,now,'opt_out');
};

/**
 * المدرس وصل نسبة التحذير من حد ساعاته (subscriptions بتطلع الحدث وقت العبور بس) ← مهمة للتنسيق مرة واحدة
 * (dedupe بالحدث؛ ولو فيه مهمة مفتوحة لنفس المدرس مبتتكررش). scope=teacher، مش تواصل مع أسرة.
 */
export const onTeacherNearCapacity: EventHandler<'teacher.nearCapacity'> = async (event, { env, tx, now }) => {
  const { teacherId } = event.payload;
  // M-05: حدث متأخر ← الحد بيتحسب تاني دلوقتي (لو نزل تحت النسبة مفيش مهمة)، ومهمة مفتوحة واحدة بس للمدرس — الاتنين
  // بيتأكدوا جوه نفس الـ batch (حدثين في نفس اللحظة ← التاني بيترفض ويتعاد ويلاقي المهمة).
  const warn = await capacityWarnPercent(env.DB);
  if (!(await env.DB.prepare(TEACHER_NEAR_CAPACITY_SQL).bind(teacherId, '', warn).first())) return;
  if (await hasOpenTeacherTask(env.DB, teacherId, 'teacher_near_capacity')) return;
  tx.assert(TEACHER_NEAR_CAPACITY_SQL, [teacherId, '', warn]);
  tx.assert(NO_OPEN_TEACHER_TASK_SQL, [teacherId, 'teacher_near_capacity']);
  await createTask(env.DB, tx, {
    scope: 'teacher', teacherId, typeKey: 'teacher_near_capacity', dueAt: now.toISOString(), assigneeId: null, dedupeKey: nearCapacityKey(teacherId, event.id),
  }, now);
};

/**
 * M-03: حصة متولدة اتخطت بسبب تضارب ← مهمة للتنسيق (scope teacher + subscription_id، مربوطة بالتضارب ومرة فتحه).
 * التضارب اتحل ← المهمة done · اتلغى ← cancelled. حدث متأخر: المهمة بتتفتح بس لو التضارب لسه مفتوح بنفس opened_at (assert).
 */
/** الكارت النهائي (مش مدموج) ومش ممسوح ولا متخفي — اسمه في CANONICAL_FAMILY_SQL + الإخفاء. */
const LIVE_FAMILY_SQL = `${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`;
const FAMILY_STATE_SQL = 'SELECT merged_into_id, deleted_at, anonymized_at FROM families WHERE id = ?1';

export const onLessonGenerationConflict: EventHandler<'lesson.generationConflict'> = async (event, { env, tx, now }) => {
  const p = event.payload;
  const key = lessonConflictKey(p.conflictId, p.openedAt);
  if (p.status === 'resolved') return completeOpenTasks(tx, [key], 'conflict_resolved', now);
  if (p.status === 'cancelled') return cancelOpenTasks(tx, [key], 'conflict_cancelled', now);
  // M-10: التضارب لسه مفتوح + كارته مش متخفي (وقت القراءة ووقت الـ commit).
  // M-11: الكارت ممكن يكون اتدمج (المصدر deleted_at) والتضارب لسه متنقلش — الحكم على الكارت النهائي في السلسلة، مش المصدر.
  if (!(await env.DB.prepare(CONFLICT_OPEN_SQL).bind(p.conflictId, p.openedAt).first())) return;
  const c = (await getConflict(env.DB, p.conflictId))!;
  const final = await canonicalFamilyId(env.DB, c.family_id);
  const fam = await env.DB.prepare(FAMILY_STATE_SQL).bind(final).first<{ merged_into_id: string | null; deleted_at: string | null; anonymized_at: string | null }>();
  // الكارت النهائي اتدمج في نفس اللحظة (بين قراية السلسلة والفحص) ← نعيد الحدث (throw) عشان يتحكم على الكارت النهائي الجديد.
  if (fam?.merged_into_id) throw new Error('family merged concurrently; retry on the canonical family');
  if (!fam || fam.anonymized_at || fam.deleted_at) return; // متخفي أو ممسوح ← مفيش مهمة
  tx.assert(CONFLICT_OPEN_SQL, [p.conflictId, p.openedAt]);
  tx.assert(LIVE_FAMILY_SQL, [final]);
  await createTask(env.DB, tx, {
    scope: 'teacher', teacherId: c.teacher_id, subscriptionId: c.subscription_id, typeKey: 'lesson_conflict', dueAt: c.starts_at, assigneeId: null, dedupeKey: key,
  }, now);
};

/** M-06: تعليق طوارئ ← مهمة إعادة توزيع واحدة للتنسيق (لو الملف لسه متعلق). */
export const onTeacherSuspended: EventHandler<'teacher.suspended'> = async (event, { env, tx, now }) => {
  const { teacherId, suspendedAt } = event.payload;
  const stillOff = 'SELECT 1 FROM teachers WHERE id = ?1 AND active = 0 AND deleted_at IS NULL';
  if (!(await env.DB.prepare(stillOff).bind(teacherId).first())) return;
  tx.assert(stillOff, [teacherId]);
  await createTask(env.DB, tx, {
    scope: 'teacher', teacherId, typeKey: 'teacher_reassign', dueAt: now.toISOString(), assigneeId: null, dedupeKey: teacherReassignKey(teacherId, suspendedAt),
  }, now);
};

/** بند الاستعادة ١: تنبيه نظام لطابور الإدارة بنفس شكل تنبيهات worker/alerts (assignee من الإعدادات، dedupe على المفتاح). */
function resetCodeAlert(tx: HandlerCtx['tx'], now: Date, dedupeKey: string, title: string, actor: string) {
  const alertId = ulid();
  tx.run(
    `INSERT INTO tasks (id, scope, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
     VALUES (?1, 'system', 'system_alert', ?2, ?3,
       COALESCE((SELECT json_extract(value_json, '$') FROM settings WHERE key = 'tasks.system_alert_assignee_id' AND deleted_at IS NULL), 'role:admin'),
       'open', ?4, ?3, ?5, ?3)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [alertId, title, now.toISOString(), dedupeKey, actor],
    { entity: 'tasks', entityId: alertId, action: 'create', after: { type_key: 'system_alert', dedupe_key: dedupeKey } },
  );
}

/** كل كود استعادة بيتصدر لازم يرفع تنبيه — مفيش إصدار صامت. */
export const onResetCodeIssued: EventHandler<'auth.resetCodeIssued'> = async (event, { tx, now }) => {
  const p = event.payload;
  resetCodeAlert(tx, now, `reset_code_issued:${p.codeId}`, `كود استعادة كلمة سر اتصدر لحساب ${p.userId} بواسطة ${p.issuedBy}.`, `user:${p.issuedBy}`);
};

/** استرداد من نفس عنوان شبكة المُصدر ← تنبيه منفصل للمراجعة. */
export const onResetCodeFlagged: EventHandler<'auth.resetCodeFlagged'> = async (event, { tx, now }) => {
  const p = event.payload;
  resetCodeAlert(tx, now, `reset_code_flagged:${p.codeId}`, `كود استعادة كلمة السر لحساب ${p.userId} اتسترد من نفس عنوان الشبكة الخاص بمُصدره (${p.issuedBy}). راجع إن كان الاسترداد سليمًا.`, `user:${p.userId}`);
};
