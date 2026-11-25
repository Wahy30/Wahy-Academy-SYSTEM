// منطق وحدة tasks — الكاتب الوحيد لـ tasks (مهمة ٦: نواة صغيرة؛ مهمة ١١ بتكمل عليها: المتابعة، الإنذار المبكر، الشاشات، مهام النظام).
// الثابت من دلوقتي (عشان مهمة ١١ تبني عليه من غير ما تكسر): شكل الجدول (migration 0002)، dedupe_key UNIQUE،
// المفاتيح في TASK_TYPE_KEYS، والعنوان من الاسم المعروض للنوع (مفيش بيانات شخصية في العنوان).
// مهام النظام (system_alert) لسه بتتكتب من src/worker/alerts.ts — TODO(task 11): تتنقل هنا.
import type { HandlerTx } from '../../contracts/module';
import type { TaskScope, TaskTypeKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { getLabels } from '../core/labels';
import { getUserRef, settingString } from '../core/queries';
import { FALLBACK_ASSIGNEE, FALLBACK_COORDINATOR_SETTING } from './keys';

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
}

/** المسؤول الفعلي: مسؤول الكارت لو نشط ← المنسّق المحدد في settings لو نشط ← طابور دور التنسيق. */
export async function resolveAssignee(db: D1Database, userId: string | null): Promise<string> {
  if (userId && (await getUserRef(db, userId))?.active) return userId;
  const fallback = await settingString(db, FALLBACK_COORDINATOR_SETTING);
  if (fallback && (await getUserRef(db, fallback))?.active) return fallback;
  return FALLBACK_ASSIGNEE;
}

async function titleOf(db: D1Database, typeKey: TaskTypeKey, suffix?: string): Promise<string> {
  const label = (await getLabels(db, 'task_types')).find((l) => l.key === typeKey)!.label;
  return suffix ? `${label} (${suffix})` : label;
}

/**
 * مهمة جديدة — مرة واحدة بس لكل dedupe_key (ON CONFLICT DO NOTHING): لو الحدث أو الـ Cron اتعاد مفيش تكرار.
 * الـ CHECK في الـ DB بيفرض family_id مع scope=family و teacher_id مع scope=teacher.
 */
export async function createTask(db: D1Database, tx: HandlerTx, t: NewTask, now: Date): Promise<void> {
  const id = ulid();
  const at = now.toISOString();
  const assignee = await resolveAssignee(db, t.assigneeId);
  const title = await titleOf(db, t.typeKey, t.suffix);
  tx.run(
    `INSERT INTO tasks (id, scope, family_id, subscription_id, teacher_id, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'open', ?10, ?11, ?12, ?11)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [id, t.scope, t.familyId ?? null, t.subscriptionId ?? null, t.teacherId ?? null, t.typeKey, title, t.dueAt, assignee, t.dedupeKey, at, tx.actor],
    { entity: 'tasks', entityId: id, action: 'create', after: { scope: t.scope, family_id: t.familyId ?? null, type_key: t.typeKey, due_at: t.dueAt, assignee_id: assignee, dedupe_key: t.dedupeKey } },
  );
}

/** إلغاء المهام المفتوحة بالـ dedupe keys دي (مثلًا تذكيرات تجربة اتأجلت). idempotent. */
export function cancelOpenTasks(tx: HandlerTx, keys: readonly string[], reason: string, now: Date): void {
  if (!keys.length) return;
  tx.run(
    `UPDATE tasks SET status = 'cancelled', updated_at = ?2 WHERE status = 'open' AND deleted_at IS NULL AND dedupe_key IN (SELECT value FROM json_each(?1))`,
    [JSON.stringify(keys), now.toISOString()],
    { entity: 'tasks', entityId: keys[0]!, action: 'cancel', after: { dedupe_keys: keys, reason } },
  );
}
