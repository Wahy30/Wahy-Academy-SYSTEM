-- قرار 7 ديسمبر (بعد قرار اللجنة): إصدار كود استعادة كلمة سر حدث روتيني مالوش فعل مطلوب من المالك،
-- فمكانه سجل المراجعة بس: مفيش مهمة مفتوحة في الطابور ومفيش إشعار في المركز.
-- اللي بيفضل تنبيه هو الحالة الأمنية: الاسترداد من نفس عنوان الشبكة (reset_code_flagged) — مهمة + إشعار.
-- 1) إشعارات الإصدار اللي دخلت من backfill 0177 تتشال (نفس قاعدة 0178، للتأكيد على أي بيئة).
DELETE FROM system_notification_reads WHERE notification_id IN (
  SELECT id FROM system_notifications WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:'
);
DELETE FROM system_notifications WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:';

-- 2) إشعارات الاسترداد المشروعة اللي اتشالت بالغلط في أول نسخة من 0178 ترجع من مهامها القائمة (مفيش نسخ بيانات: نفس المصدر).
INSERT INTO system_notifications (id, dedupe_key, title, occurrences, first_at, last_at, alerted_at, created_at, created_by, updated_at, updated_by)
SELECT 'ntf_' || t.id, t.dedupe_key,
  substr(CASE WHEN instr(t.title, char(10)) > 0 THEN substr(t.title, 1, instr(t.title, char(10)) - 1) ELSE t.title END, 1, 1000),
  1, t.created_at, max(t.created_at, COALESCE(t.updated_at, t.created_at)), t.created_at,
  t.created_at, 'legacy', max(t.created_at, COALESCE(t.updated_at, t.created_at)), 'legacy'
FROM tasks t
WHERE t.scope = 'system' AND t.type_key = 'system_alert' AND t.dedupe_key IS NOT NULL AND t.deleted_at IS NULL
  AND substr(t.dedupe_key, 1, 19) = 'reset_code_flagged:' AND length(t.title) > 0
ON CONFLICT (dedupe_key) DO NOTHING;

-- 3) قفل مهام الإصدار المفتوحة، مع سطر سجل واحد بالعدد (السجل نفسه مش بيتلمس).
INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT 'aud_mig_0179_reset_alerts', NULL, 'migration:0179', 'tasks', 'reset_code_issued', 'close_suppressed_alerts',
  json_object('open', (SELECT count(*) FROM tasks WHERE scope = 'system' AND type_key = 'system_alert' AND status = 'open' AND deleted_at IS NULL AND substr(dedupe_key, 1, 18) = 'reset_code_issued:')),
  json_object('open', 0, 'reason', 'routine_code_issuance_is_audit_only'), NULL, '2026-12-07T02:25:00.000Z';
UPDATE tasks SET status = 'done', updated_at = '2026-12-07T02:25:00.000Z'
 WHERE scope = 'system' AND type_key = 'system_alert' AND status = 'open' AND deleted_at IS NULL
   AND substr(dedupe_key, 1, 18) = 'reset_code_issued:';
