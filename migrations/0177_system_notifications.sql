-- جرس إشعارات السيستم (طلب أحمد 6 ديسمبر 2026): سجل دايم لكل تنبيه نظام + حالة القراءة لكل مستخدم.
-- ⚠️ محتاج موافقة أحمد قبل التطبيق على staging أو production.
-- الكاتب الوحيد للجدولين وحدة core: الصف بيتكتب من `systemAlertStatements` (src/worker/alerts.ts) في نفس batch
-- مهمة التنبيه، والقراءة من مسارات /system/notifications. مفيش family_id ولا بيانات شخصية: العنوان نفس عنوان مهمة النظام.
-- التصنيف والخطورة واللينك بيتحسبوا وقت القراءة من مفتاح التكرار (src/shared/system-notifications.ts) — مصدر واحد في الكود.
-- الحالة (مفتوح/اتقفل) بتتقرا من مهمة النظام بنفس dedupe_key — مفيش حالة مكررة هنا.
CREATE TABLE system_notifications (
  id TEXT PRIMARY KEY NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE CHECK (length(dedupe_key) BETWEEN 1 AND 300),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 1000),
  occurrences INTEGER NOT NULL DEFAULT 1 CHECK (typeof(occurrences) = 'integer' AND occurrences >= 1),
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  -- آخر مرة لازم الناس تتنبّه فيها من جديد (أول ظهور، أو رجوع بعد ما المهمة اتقفلت). القراءة قبله = غير مقروء.
  alerted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (first_at <= last_at AND alerted_at <= last_at)
);
CREATE INDEX idx_system_notifications_last ON system_notifications(last_at DESC, id DESC);
CREATE INDEX idx_system_notifications_alerted ON system_notifications(alerted_at);

CREATE TABLE system_notification_reads (
  id TEXT PRIMARY KEY NOT NULL,
  notification_id TEXT NOT NULL REFERENCES system_notifications(id),
  user_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  UNIQUE (notification_id, user_id)
);
CREATE INDEX idx_system_notification_reads_user ON system_notification_reads(user_id, notification_id);

-- السجل بيبدأ من التنبيهات الموجودة: كل مهمة تنبيه نظام (مفتوحة أو مقفولة) بقت إشعار، أول سطر من العنوان بس.
INSERT INTO system_notifications (id, dedupe_key, title, occurrences, first_at, last_at, alerted_at, created_at, created_by, updated_at, updated_by)
SELECT 'ntf_' || t.id, t.dedupe_key,
  substr(CASE WHEN instr(t.title, char(10)) > 0 THEN substr(t.title, 1, instr(t.title, char(10)) - 1) ELSE t.title END, 1, 1000),
  1, t.created_at, max(t.created_at, COALESCE(t.updated_at, t.created_at)), t.created_at,
  t.created_at, 'legacy', max(t.created_at, COALESCE(t.updated_at, t.created_at)), 'legacy'
FROM tasks t
WHERE t.scope = 'system' AND t.type_key = 'system_alert' AND t.dedupe_key IS NOT NULL AND t.deleted_at IS NULL
  AND length(t.title) > 0;
