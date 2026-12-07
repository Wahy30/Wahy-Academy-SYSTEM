// تنبيه نظام من جوه ترانزاكشن إجراء (مش من الـ cron): مهمة الطابور + إشعار المركز في نفس اللحظة.
// نفس نص upsert بتاع `worker/alerts.ts` (مصدر واحد في shared) — والفرق الوحيد إن ده بيتكتب بـ tx مع الإجراء نفسه،
// فاللي بيتسجل هو اللي اتنفذ فعلًا (قاعدة: التسجيل بعد نجاح العملية، مش قبلها).
import type { HandlerTx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { isNotifiable, notificationTitle } from '../../shared/system-notifications';
import { DEFAULT_SYSTEM_ALERT_ASSIGNEE, SYSTEM_ALERT_ASSIGNEE_SETTING } from '../../worker/alerts';

export function systemAlertInTx(tx: HandlerTx, a: { dedupeKey: string; title: string; actor: string; at: string }): void {
  const id = ulid();
  tx.run(
    `INSERT INTO tasks (id, scope, type_key, title, due_at, assignee_id, status, dedupe_key, created_at, created_by, updated_at)
     VALUES (?1, 'system', 'system_alert', ?2, ?3,
       COALESCE((SELECT json_extract(value_json, '$') FROM settings WHERE key = ?4 AND deleted_at IS NULL), ?5),
       'open', ?6, ?3, ?7, ?3)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [id, a.title, a.at, SYSTEM_ALERT_ASSIGNEE_SETTING, DEFAULT_SYSTEM_ALERT_ASSIGNEE, a.dedupeKey, a.actor],
    { entity: 'tasks', entityId: id, action: 'create', after: { type_key: 'system_alert', dedupe_key: a.dedupeKey } },
  );
  // الإشعار بيتكتب عن طريق appender وحدة core (هي مالك الجدول) — مش كتابة مباشرة من tasks.
  if (isNotifiable(a.dedupeKey)) tx.append('core.systemNotification', { dedupeKey: a.dedupeKey, title: notificationTitle(a.title), actor: a.actor, at: a.at });
}
