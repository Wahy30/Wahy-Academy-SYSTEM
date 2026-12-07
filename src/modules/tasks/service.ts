// منطق وحدة tasks — الكاتب الوحيد لـ tasks (مهمة ٦: نواة صغيرة؛ مهمة ١١ بتكمل عليها: المتابعة، الإنذار المبكر، الشاشات، مهام النظام).
// الثابت من دلوقتي (عشان مهمة ١١ تبني عليه من غير ما تكسر): شكل الجدول (migration 0002)، dedupe_key UNIQUE،
// المفاتيح في TASK_TYPE_KEYS، والعنوان من الاسم المعروض للنوع (مفيش بيانات شخصية في العنوان).
// مهام النظام (system_alert) لسه بتتكتب من src/worker/alerts.ts — TODO(task 11): تتنقل هنا.
import type { HandlerTx } from '../../contracts/module';
import type { TaskScope, TaskTypeKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { getLabels } from '../core/labels';
import { getUserRef, settingString } from '../core/queries';
import { CONTACT_TASK_TYPES, FALLBACK_ASSIGNEE, FALLBACK_COORDINATOR_SETTING } from './keys';
import { FAMILY_AND_MERGED_SQL } from '../families/queries';
import { DEFAULT_SYSTEM_ALERT_ASSIGNEE, SYSTEM_ALERT_ASSIGNEE_SETTING } from '../../worker/alerts';

export interface NewTask {
  scope: TaskScope;
  familyId?: string | null;
  teacherId?: string | null;
  subscriptionId?: string | null;
  typeKey: TaskTypeKey;
  /** إضافة قصيرة للعنوان من الكود (مثلًا «٢٤ ساعة») — ممنوع أي اسم أو رقم. */
  suffix?: string;
  dueAt: string;
  /** مسؤول الكارت؛ لو مش نشط ← طابور التنسيق. */
  assigneeId: string | null;
  dedupeKey: string;
  /**
   * مهمة تواصل مع الأسرة (تذكير، جروب، عرض، إعادة حجز…) ← ممنوعة على كارت opt-out (CLAUDE.md §٧ قاعدة ٨ —
   * قرار مراجعة PR #7: مفيش أي مهمة تواصل مع opt-out).
   */
  contact?: boolean;
}

/** شرط tx.assert (مراجعة ChatGPT M-05): الكارت ?1 نهائي (مش مدموج ولا ممسوح) ومش متخفي وقت الـ commit. */
export const OPEN_FAMILY_SQL = 'SELECT 1 FROM families WHERE id = ?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL';
/** نفس الشرط + الأسرة مش opt-out (مهام التواصل). */
export const CONTACTABLE_FAMILY_SQL = `${OPEN_FAMILY_SQL} AND contact_opt_out = 0`;
/** شرط tx.assert: مفيش مهمة بالـ dedupe_key ?1 لسه — عشان الـ audit يتسجل بس لو الإدخال حصل فعلًا (Low). */
const NO_TASK_WITH_KEY_SQL = 'SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE dedupe_key = ?1)';

/**
 * المسؤول الفعلي: مسؤول الكارت لو نشط (ومش حساب مدرس) ← المنسّق المحدد في settings لو نشط وبدور التنسيق فعلًا
 * ← طابور دور التنسيق. (مراجعة ChatGPT Low: الدور مش بس الحساب نشط.)
 */
export async function resolveAssignee(db: D1Database, userId: string | null): Promise<string> {
  const own = userId ? await getUserRef(db, userId) : null;
  if (own?.active && own.role !== 'teacher') return own.id;
  const fallbackId = await settingString(db, FALLBACK_COORDINATOR_SETTING);
  const fallback = fallbackId ? await getUserRef(db, fallbackId) : null;
  if (fallback?.active && fallback.role === 'coordinator') return fallback.id;
  return FALLBACK_ASSIGNEE;
}

async function titleOf(db: D1Database, typeKey: TaskTypeKey, suffix?: string): Promise<string> {
  const label = (await getLabels(db, 'task_types')).find((l) => l.key === typeKey)!.label;
  return suffix ? `${label} (${suffix})` : label;
}

/**
 * مهمة جديدة — مرة واحدة بس لكل dedupe_key: لو الحدث أو الـ Cron اتعاد مفيش تكرار ولا سطر audit زيادة
 * (موجودة ← مفيش كتابة خالص؛ اتعملت في نفس اللحظة ← tx.assert بيرفض الـ batch والـ handler يتعاد ويلاقيها).
 * مهمة أسرة (M-05): الكارت لازم يكون نهائي وغير متخفي (و opt-out ممنوع لمهام التواصل) — بيتفحص دلوقتي
 * (حدث متأخر ← مفيش مهمة، من غير فشل) وتاني بـ tx.assert وقت الـ commit؛ والـ trigger (0015) آخر خط.
 * الـ CHECK في الـ DB بيفرض family_id مع scope=family و teacher_id مع scope=teacher.
 * بترجع true لو المهمة اتحطت في الـ batch.
 */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function createTask(db: D1Database, tx: HandlerTx, t: NewTask, now: Date, taskId?: string): Promise<boolean> {
  if (await db.prepare('SELECT 1 FROM tasks WHERE dedupe_key = ?1').bind(t.dedupeKey).first()) return false;
  if (t.familyId) {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const famSql = t.contact || CONTACT_TASK_TYPES.includes(t.typeKey) ? CONTACTABLE_FAMILY_SQL : OPEN_FAMILY_SQL;
    if (!(await db.prepare(famSql).bind(t.familyId).first())) return false;
    tx.assert(famSql, [t.familyId]);
  }
  tx.assert(NO_TASK_WITH_KEY_SQL, [t.dedupeKey]);
  const id = taskId ?? ulid();
  const at = now.toISOString();
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // مرحلة ٢: «املا تقرير التقدم» للمدرس نفسه (حسابه نشط) — غير كده طابور التنسيق.
  const teacherSelf = t.typeKey === 'progress_report_fill' && t.assigneeId ? await getUserRef(db, t.assigneeId) : null;
  const assignee = teacherSelf?.active && teacherSelf.role === 'teacher' ? teacherSelf.id : t.typeKey === 'early_warning_overdue' ? DEFAULT_SYSTEM_ALERT_ASSIGNEE : t.scope === 'system' && t.typeKey === 'system_alert' ? (await settingString(db, SYSTEM_ALERT_ASSIGNEE_SETTING)) || DEFAULT_SYSTEM_ALERT_ASSIGNEE : await resolveAssignee(db, t.assigneeId);
  // Manual requests must never silently fall back to another assignee.
  if (taskId && assignee !== t.assigneeId) return false;
  const title = await titleOf(db, t.typeKey, t.suffix);
  tx.run(
    `INSERT INTO tasks (id, scope, family_id, subscription_id, teacher_id, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'open', ?10, ?11, ?12, ?11)`,
    [id, t.scope, t.familyId ?? null, t.subscriptionId ?? null, t.teacherId ?? null, t.typeKey, title, t.dueAt, assignee, t.dedupeKey, at, tx.actor],
    { entity: 'tasks', entityId: id, action: 'create', after: { scope: t.scope, family_id: t.familyId ?? null, type_key: t.typeKey, due_at: t.dueAt, assignee_id: assignee, dedupe_key: t.dedupeKey } },
  );
  return true;
}

/** المهام المفتوحة بالـ dedupe keys دي اتعملت فعلًا (مثلًا الأسرة دخلت الجروب، العرض اتبعت) ← done. idempotent. */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function completeOpenTasks(tx: HandlerTx, keys: readonly string[], reason: string, now: Date, taskId?: string): void {
  if (!keys.length && !taskId) return;
  const predicate = taskId ? 'id = ?1' : 'dedupe_key IN (SELECT value FROM json_each(?1))';
  tx.run(
    `UPDATE tasks SET status = 'done', updated_at = ?2 WHERE status = 'open' AND deleted_at IS NULL AND ${predicate}`,
    [taskId ?? JSON.stringify(keys), now.toISOString()],
    taskId ? { entity:'tasks', entityId:taskId, action:'complete', before:{status:'open'}, after:{status:'done',reason} }
      : { entity: 'tasks', entityId: keys[0]!, action: 'complete', before: { status: 'open', dedupe_keys: keys }, after: { status: 'done', dedupe_keys: keys, reason } },
  );
}

/** إلغاء المهام المفتوحة بالـ dedupe keys دي (مثلًا تذكيرات تجربة اتأجلت). idempotent. */
export function cancelOpenTasks(tx: HandlerTx, keys: readonly string[], reason: string, now: Date): void {
  if (!keys.length) return;
  tx.run(
    `UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE status = 'open' AND deleted_at IS NULL AND dedupe_key IN (SELECT value FROM json_each(?1))`,
    [JSON.stringify(keys), now.toISOString()],
    { entity: 'tasks', entityId: keys[0]!, action: 'cancel', before: { status: 'open', dedupe_keys: keys }, after: { status: 'cancelled', dedupe_keys: keys, reason } },
  );
}

/**
 * الأسرة طلبت opt-out ← مهام التواصل المفتوحة عليها (وعلى الكروت اللي اتدمجت فيها) بتتلغي. idempotent.
 * شرط الـ commit: الأسرة لسه opt-out (لو رجعت في نفس اللحظة الـ batch بيترفض والحدث بيتعاد على الحالة الحالية).
 */
export function cancelContactTasks(tx: HandlerTx, familyId: string, now: Date): void {
  tx.assert('SELECT 1 FROM families WHERE id = ?1 AND contact_opt_out = 1', [familyId]);
  tx.run(
    `UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE status = 'open' AND deleted_at IS NULL AND family_id IN ${FAMILY_AND_MERGED_SQL}
       AND type_key IN (SELECT value FROM json_each(?3))`,
    [familyId, now.toISOString(), JSON.stringify(CONTACT_TASK_TYPES)],
    { entity: 'tasks', entityId: familyId, action: 'cancel', before: { status: 'open', family_id: familyId, types: CONTACT_TASK_TYPES }, after: { status: 'cancelled', family_id: familyId, reason: 'contact_opt_out', types: CONTACT_TASK_TYPES } },
  );
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function cancelPaidFollowups(db: D1Database, tx: HandlerTx, familyId: string, recordedAt: string, now: Date): Promise<void> {
  const where = `family_id IN ${FAMILY_AND_MERGED_SQL} AND scope='family' AND type_key='followup' AND status='open' AND deleted_at IS NULL AND created_at<=?2`;
  const args = [familyId, recordedAt];
  if (!await db.prepare(`SELECT 1 FROM tasks WHERE ${where} LIMIT 1`).bind(...args).first()) return;
  tx.assert(`SELECT 1 FROM tasks WHERE ${where} LIMIT 1`, args);
  tx.run(`UPDATE tasks SET status='cancelled',updated_at=?3 WHERE ${where}`, [...args, now.toISOString()],
    { entity:'tasks', entityId:familyId, action:'cancel', after:{reason:'payment_recorded',type_key:'followup'} });
}

/** في مهمة مفتوحة من النوع ده للمدرس ده؟ (مهمة حد الساعات مرة واحدة لحد ما تتقفل). */
export const NO_OPEN_TEACHER_TASK_SQL = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE scope = 'teacher' AND teacher_id = ?1 AND type_key = ?2 AND status = 'open' AND deleted_at IS NULL)`;
export async function hasOpenTeacherTask(db: D1Database, teacherId: string, typeKey: TaskTypeKey): Promise<boolean> {
  return !!(await db.prepare(`SELECT 1 FROM tasks WHERE scope = 'teacher' AND teacher_id = ?1 AND type_key = ?2 AND status = 'open' AND deleted_at IS NULL`).bind(teacherId, typeKey).first());
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const NO_OPEN_FAMILY_FOLLOWUP_SQL = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE scope = 'family' AND family_id IN ${FAMILY_AND_MERGED_SQL} AND type_key = 'followup' AND status = 'open' AND deleted_at IS NULL)`;
