// مهام التنبيه للإدارة (scope=system, type_key=system_alert).
// TODO(task 11): وحدة tasks هي صاحبة جدول tasks — لما تتبني، الكتابة دي تتنقل لها (أو تتعمل عبر عقدها).
// قرار المالك (مهمة ١): مهام النظام بتروح لـ 'role:admin' (طابور الإدارة) دلوقتي.
// TODO(بعد مهمة ٢ — users): تتنقل لشخص محدد من settings عن طريق `tasks.system_alert_assignee_id`
// (الـ override ده شغال من دلوقتي لو اتحط، بس مفيش شاشة ليه لسه).
import type { ActorRef } from '../contracts/types';
import { ulid } from '../shared/ulid';

export const SYSTEM_ALERT_ASSIGNEE_SETTING = 'tasks.system_alert_assignee_id';
export const DEFAULT_SYSTEM_ALERT_ASSIGNEE = 'role:admin';

export interface SystemAlert {
  /** مثلًا `event_failed:<event_id>` — نفس التنبيه ميتكررش. */
  dedupeKey: string;
  title: string;
  actor: ActorRef;
  now: Date;
}

/** سطرين للـ batch: المهمة (لو مش موجودة) + audit ليها (بس لو اتعملت فعلًا). */
export function systemAlertStatements(db: D1Database, a: SystemAlert): D1PreparedStatement[] {
  const id = ulid();
  const at = a.now.toISOString();
  return [
    db
      .prepare(
        `INSERT INTO tasks (id, scope, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
         VALUES (?1, 'system', 'system_alert', ?2, ?3,
           COALESCE((SELECT json_extract(value_json, '$') FROM settings WHERE key = ?4 AND deleted_at IS NULL), ?5),
           'open', ?6, ?3, ?7, ?3)
         ON CONFLICT (dedupe_key) DO NOTHING`,
      )
      .bind(id, a.title, at, SYSTEM_ALERT_ASSIGNEE_SETTING, DEFAULT_SYSTEM_ALERT_ASSIGNEE, a.dedupeKey, a.actor),
    db
      .prepare(
        `INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
         SELECT ?1, NULL, ?2, 'tasks', ?3, 'create', NULL, ?4, NULL, ?5
         WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?3)`,
      )
      .bind(ulid(), a.actor, id, JSON.stringify({ type_key: 'system_alert', dedupe_key: a.dedupeKey, title: a.title }), at),
  ];
}
