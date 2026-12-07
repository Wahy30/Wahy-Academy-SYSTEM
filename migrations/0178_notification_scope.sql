-- نطاق مركز إشعارات المالك: **إصدار** كود استعادة كلمة السر مش إشعار. الحدث بيتسجل في سجل المراجعة
-- (صف password_reset_codes/issue في نفس ترانزاكشن الإصدار)، بس مكانه مش جرس المالك.
-- المصدر الوحيد للقاعدة: NOTIFICATION_EXCLUDED_PREFIXES في src/shared/system-notifications.ts، والفلتر بيتطبق وقت القراءة كمان.
-- الصفوف اللي دخلت السجل من الـ backfill في 0177 بتتشال هنا؛ جدول tasks و audit_log مش بيتلمسوا.
-- ملاحظة: الاسترداد من نفس عنوان الشبكة (reset_code_flagged) حالة أمنية حقيقية — بيفضل إشعار، مش مستبعد هنا.
DELETE FROM system_notification_reads WHERE notification_id IN (
  SELECT id FROM system_notifications WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:'
);
DELETE FROM system_notifications WHERE substr(dedupe_key, 1, 18) = 'reset_code_issued:';
