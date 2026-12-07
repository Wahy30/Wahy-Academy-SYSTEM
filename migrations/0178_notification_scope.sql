-- نطاق مركز إشعارات المالك: أكواد استعادة كلمة السر مش إشعارات. الحدث بيتسجل في سجل المراجعة ومهمة النظام بتاعته
-- زي ما هو (بند الاستعادة ١: مفيش إصدار صامت)، بس مكانه مش جرس المالك. المصدر الوحيد للقاعدة:
-- NOTIFICATION_EXCLUDED_PREFIXES في src/shared/system-notifications.ts، والفلتر بيتطبق وقت القراءة كمان.
-- الصفوف اللي دخلت السجل من الـ backfill في 0177 بتتشال هنا؛ جدول tasks و audit_log مش بيتلمسوا.
DELETE FROM system_notification_reads WHERE notification_id IN (
  SELECT id FROM system_notifications
   WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:' OR substr(dedupe_key, 1, 19) = 'reset_code_flagged:'
);
DELETE FROM system_notifications
 WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:' OR substr(dedupe_key, 1, 19) = 'reset_code_flagged:';
