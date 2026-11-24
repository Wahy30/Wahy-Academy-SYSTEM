-- 0001_init: أول migration — جدول settings (وحدة core).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at.
-- ممنوع تخزين أسعار هنا (الأسعار في price_list — مهمة ٧).
CREATE TABLE settings (
  id          TEXT PRIMARY KEY,           -- ulid
  key         TEXT NOT NULL UNIQUE,        -- مفتاح ثابت في الكود
  value_json  TEXT NOT NULL,
  created_at  TEXT NOT NULL,               -- ISO-8601 UTC
  created_by  TEXT,                        -- users.id (FK بيتضاف مع جدول users في مهمة ٢)
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
