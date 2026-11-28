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
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  eventId?: string; // Internal outbox ID only, never payload or raw error.
  actor: ActorRef;
  now: Date;
}

/** إنشاء التنبيه وaudit مرة واحدة؛ ومع eventId نضيف المعرف الجديد وaudit في نفس الـ batch. */
export function systemAlertStatements(db: D1Database, a: SystemAlert): D1PreparedStatement[] {
  const id = ulid();
  const at = a.now.toISOString();
  const title = a.eventId ? a.title + '\n' + a.eventId : a.title;
  const statements = [
    db
      .prepare(
        `INSERT INTO tasks (id, scope, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
         VALUES (?1, 'system', 'system_alert', ?2, ?3,
           COALESCE((SELECT json_extract(value_json, '$') FROM settings WHERE key = ?4 AND deleted_at IS NULL), ?5),
           'open', ?6, ?3, ?7, ?3)
         ON CONFLICT (dedupe_key) DO NOTHING`,
      )
      .bind(id, title, at, SYSTEM_ALERT_ASSIGNEE_SETTING, DEFAULT_SYSTEM_ALERT_ASSIGNEE, a.dedupeKey, a.actor),
    db
      .prepare(
        `INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
         SELECT ?1, NULL, ?2, 'tasks', ?3, 'create', NULL, ?4, NULL, ?5
         WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?3)`,
      )
      .bind(ulid(), a.actor, id, JSON.stringify({ type_key: 'system_alert', dedupe_key: a.dedupeKey, title }), at),
  ];
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // A grouped alert uses its existing title as the message body. Append each ID exactly once, with its audit, in the final-event batch.
  if (a.eventId) {
    const missing = 'dedupe_key = ?1 AND instr(char(10) || title || char(10), char(10) || ?2 || char(10)) = 0';
    statements.push(
      db.prepare(`INSERT INTO audit_log (id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at)
        SELECT ?3,NULL,?4,'tasks',id,'append_event',json_object('title',title),json_object('event_id',?2,'title',title || char(10) || ?2),NULL,?5
        FROM tasks WHERE ${missing}`).bind(a.dedupeKey,a.eventId,ulid(),a.actor,at),
      db.prepare(`UPDATE tasks SET title = title || char(10) || ?2, updated_at = ?3 WHERE ${missing}`).bind(a.dedupeKey,a.eventId,at),
    );
  }
  return statements;
}
