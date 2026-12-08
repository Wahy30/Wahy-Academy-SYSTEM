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

/**
 * معرّفات المهام المتأثرة قبل التحديث (قرار ٨ ديسمبر ٢٠٢٦): كل سطر سجل لازم يشاور على مهمة
 * موجودة فعلًا. التحديث نفسه لسه مقيد بـ`status='open'`، فالسطر بيعكس تغيير حصل فعلًا.
 */
async function affectedOpenTasks(db: D1Database, where: string, ...params: unknown[]): Promise<{ id: string; family_id: string | null }[]> {
  const r = await db.prepare(`SELECT id, family_id FROM tasks WHERE status = 'open' AND deleted_at IS NULL AND ${where}`)
    .bind(...params).all<{ id: string; family_id: string | null }>();
  return r.results ?? [];
}

/**
 * كنس الأسرة جوّه نفس الـbatch (قرار ٨ ديسمبر ٢٠٢٦ — الطريق أ): مهمة اتخلقت في نفس دفعة
 * الأحداث مش باينة للقراءة اللي قبل الـbatch، فالتحديث بالمفاتيح لازم يشتغل جوّه الـbatch
 * كمان. سطر واحد على كل أسرة بعدد المهام اللي كانت باينة قبل الـbatch، والكنس مقيّد بحالة
 * `open` فمبيغيّرش مهمة اتقفلت خلاص.
 */
function sweepFamilyBatch(tx: HandlerTx, rows: readonly { family_id: string | null }[], where: string, param: unknown, at: string, status: 'done' | 'cancelled', reason: string): void {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.family_id) counts.set(r.family_id, (counts.get(r.family_id) ?? 0) + 1);
  for (const [familyId, count] of counts) {
    tx.run(
      `UPDATE tasks SET status = ?3, updated_at = ?4 WHERE status = 'open' AND deleted_at IS NULL AND family_id = ?2 AND ${where}`,
      [param, familyId, status, at],
      { entity: 'families', entityId: familyId, action: status === 'done' ? 'tasks_completed' : 'tasks_cancelled', after: { status, count }, reason },
    );
  }
}

/** المهام المفتوحة بالـ dedupe keys دي اتعملت فعلًا (مثلًا الأسرة دخلت الجروب، العرض اتبعت) ← done. idempotent. */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function completeOpenTasks(db: D1Database, tx: HandlerTx, keys: readonly string[], reason: string, now: Date, taskId?: string): Promise<void> {
  if (!keys.length && !taskId) return;
  const where = taskId ? 'id = ?1' : 'dedupe_key IN (SELECT value FROM json_each(?1))';
  const arg = taskId ?? JSON.stringify(keys);
  const rows = await affectedOpenTasks(db, where, arg);
  const at = now.toISOString();
  for (const r of rows) {
    tx.run("UPDATE tasks SET status = 'done', updated_at = ?2 WHERE id = ?1 AND status = 'open'", [r.id, at],
      { entity: 'tasks', entityId: r.id, action: 'complete', before: { status: 'open' }, after: { status: 'done', reason } });
  }
  sweepFamilyBatch(tx, rows, where, arg, at, 'done', reason);
}

/** إلغاء المهام المفتوحة بالـ dedupe keys دي (مثلًا تذكيرات تجربة اتأجلت). idempotent. */
export async function cancelOpenTasks(db: D1Database, tx: HandlerTx, keys: readonly string[], reason: string, now: Date): Promise<void> {
  if (!keys.length) return;
  const where = 'dedupe_key IN (SELECT value FROM json_each(?1))';
  const arg = JSON.stringify(keys);
  const rows = await affectedOpenTasks(db, where, arg);
  const at = now.toISOString();
  for (const r of rows) {
    tx.run("UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND status = 'open'", [r.id, at],
      { entity: 'tasks', entityId: r.id, action: 'cancel', before: { status: 'open' }, after: { status: 'cancelled', reason } });
  }
  sweepFamilyBatch(tx, rows, where, arg, at, 'cancelled', reason);
}

/**
 * الأسرة طلبت opt-out ← مهام التواصل المفتوحة عليها (وعلى الكروت اللي اتدمجت فيها) بتتلغي. idempotent.
 * شرط الـ commit: الأسرة لسه opt-out (لو رجعت في نفس اللحظة الـ batch بيترفض والحدث بيتعاد على الحالة الحالية).
 */
export async function cancelContactTasks(db: D1Database, tx: HandlerTx, familyId: string, now: Date): Promise<void> {
  tx.assert('SELECT 1 FROM families WHERE id = ?1 AND contact_opt_out = 1', [familyId]);
  const types = JSON.stringify(CONTACT_TASK_TYPES);
  const scope = `family_id IN ${FAMILY_AND_MERGED_SQL} AND type_key IN (SELECT value FROM json_each(?3))`;
  const rows = await affectedOpenTasks(db, scope, familyId, now.toISOString(), types);
  const at = now.toISOString();
  for (const r of rows) {
    tx.run("UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE id = ?1 AND status = 'open'", [r.id, at],
      { entity: 'tasks', entityId: r.id, action: 'cancel', before: { status: 'open' }, after: { status: 'cancelled', reason: 'contact_opt_out' } });
  }
  // تحديث واحد على نطاق الأسرة جوّه الـbatch (بيلحق المهام اللي اتخلقت في نفس الدفعة) + سطر الأسرة بالعدد
  tx.run(
    `UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE status = 'open' AND deleted_at IS NULL AND ${scope}`,
    [familyId, at, types],
    { entity: 'families', entityId: familyId, action: 'tasks_cancelled', after: { status: 'cancelled', count: rows.length }, reason: 'contact_opt_out' },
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
