// مهام التنبيه للإدارة (scope=system, type_key=system_alert).
// TODO(task 11): وحدة tasks هي صاحبة جدول tasks — لما تتبني، الكتابة دي تتنقل لها (أو تتعمل عبر عقدها).
// قرار المالك (مهمة ١): مهام النظام بتروح لـ 'role:admin' (طابور الإدارة) دلوقتي.
// TODO(بعد مهمة ٢ — users): تتنقل لشخص محدد من settings عن طريق `tasks.system_alert_assignee_id`
// (الـ override ده شغال من دلوقتي لو اتحط، بس مفيش شاشة ليه لسه).
import type { ActorRef } from '../contracts/types';
import { ulid } from '../shared/ulid';
import { isNotifiable, notificationTitle } from '../shared/system-notifications';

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
    // جرس الإشعارات (0173): كل تنبيه نظام بيتسجل في سجل الإشعارات في نفس الـ batch — قبل سطر المهمة عشان
    // «المهمة كانت مقفولة» يتقري من الحالة اللي قبل الـ batch (رجوع بعد الإغلاق = تنبيه جديد لكل الناس).
    systemNotificationStatement(db, a.dedupeKey, title, a.actor, at),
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

/**
 * الـ helper الوحيد لسجل إشعارات السيستم (جدول system_notifications، ملك core). نفس المفتاح = نفس الإشعار:
 * العداد بيزيد وآخر ظهور بيتحدث، والتنبيه للناس بيتجدد بس لو مهمة النظام بنفس المفتاح مش مفتوحة دلوقتي.
 * أي وحدة عايزة تنبه الإدارة تستخدم `systemAlertStatements` — ده بيكتب المهمة والإشعار مع بعض.
 */
export function systemNotificationStatement(db: D1Database, dedupeKey: string, rawTitle: string, actor: ActorRef, at: string): D1PreparedStatement {
  // مفتاح مستبعد من مركز إشعارات المالك (زي أكواد استعادة كلمة السر): المهمة والسجل بيتكتبوا عادي، الإشعار لأ.
  if (!isNotifiable(dedupeKey)) return db.prepare('SELECT 1');
  return db
    .prepare(
      `INSERT INTO system_notifications (id, dedupe_key, title, occurrences, first_at, last_at, alerted_at, created_at, created_by, updated_at, updated_by)
       VALUES (?1, ?2, ?3, 1, ?4, ?4, ?4, ?4, ?5, ?4, ?5)
       ON CONFLICT (dedupe_key) DO UPDATE SET
         title = excluded.title,
         occurrences = system_notifications.occurrences + 1,
         last_at = max(system_notifications.last_at, excluded.last_at),
         alerted_at = CASE WHEN EXISTS (SELECT 1 FROM tasks t WHERE t.dedupe_key = excluded.dedupe_key AND t.status = 'open' AND t.deleted_at IS NULL)
           THEN system_notifications.alerted_at ELSE max(system_notifications.last_at, excluded.last_at) END,
         deleted_at = NULL,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    )
    .bind(ulid(), dedupeKey, notificationTitle(rawTitle), at, actor);
}
