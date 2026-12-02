-- 0128 (تعليمات أحمد ٣ ديسمبر، staging): كل موظف ليه إيميل + «نسيت كلمة السر» بتبعت كود الاستعادة على الإيميل،
-- ولوجو الأكاديمية بيترفع من الإعدادات ويتخزن في D1 (قاعدة v2.2: ممنوع R2). إضافي forward-only بس.
ALTER TABLE users ADD COLUMN email TEXT;                        -- NULL مسموح للمستخدمين الحاليين؛ إجباري في إنشاء/تعديل من هنا ورايح
ALTER TABLE password_reset_codes ADD COLUMN email_status TEXT;  -- queued/sent/failed؛ NULL = كود صدره المالك يدويًا (مش بالإيميل)
ALTER TABLE password_reset_codes ADD COLUMN email_error TEXT;
ALTER TABLE password_reset_codes ADD COLUMN email_sent_at TEXT;

-- ملفات الأكاديمية المرفوعة من الإعدادات (اللوجو). البايتات في D1؛ التقديم من مسار عام /api/assets/academy-logo/:id.
CREATE TABLE academy_assets (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind = 'logo'),
  mime        TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes       BLOB NOT NULL,
  byte_size   INTEGER NOT NULL CHECK (byte_size > 0),
  created_at  TEXT NOT NULL,
  created_by  TEXT,
  updated_by  TEXT,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_academy_assets_kind ON academy_assets (kind, created_at);
