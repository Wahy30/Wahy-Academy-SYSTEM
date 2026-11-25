-- 0016_subscriptions: مهمة ٧ — الباقات + قائمة الأسعار + الاشتراكات + الجداول + الحصص (وحدة subscriptions).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK وعمود تاريخ بيتفلتر.
-- الفلوس integer بالسنت/القرش + currency. الحصة المتولدة بتحصل مرة واحدة ← starts_at UTC؛ الجدول متكرر ← وقت محلي + IANA.
-- مفيش بيانات حقيقية هنا. الأسعار مش هنا خالص (staging بس في seeds/staging-prices.sql لحد إجابة §١٤ س٥).

-- ===== packages — المفتاح ثابت في الكود (subscriptions/keys.ts PACKAGE_KEYS)، والاسم المعروض من settings.
CREATE TABLE packages (
  id                TEXT PRIMARY KEY,
  key               TEXT NOT NULL UNIQUE,
  lesson_minutes    INTEGER NOT NULL CHECK (lesson_minutes IN (30, 45, 60)),
  lessons_per_week  INTEGER NOT NULL CHECK (typeof(lessons_per_week) = 'integer' AND lessons_per_week BETWEEN 1 AND 7),
  active            INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at        TEXT NOT NULL,
  created_by        TEXT,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT
);

-- ===== price_list — البيت الوحيد للأسعار (CLAUDE.md §٣). الكاتب: billing (مهمة ٩)؛ لحد وقتها بالـ seed بس.
CREATE TABLE price_list (
  id              TEXT PRIMARY KEY,
  package_id      TEXT NOT NULL REFERENCES packages (id),
  currency        TEXT NOT NULL CHECK (currency IN ('USD', 'EGP')),
  amount          INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),   -- بالسنت/القرش، للشهر
  effective_from  TEXT NOT NULL CHECK (date(effective_from) IS effective_from),         -- YYYY-MM-DD (القاهرة)
  created_at      TEXT NOT NULL,
  created_by      TEXT,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX idx_price_list_package ON price_list (package_id);
CREATE UNIQUE INDEX uq_price_list_effective ON price_list (package_id, currency, effective_from) WHERE deleted_at IS NULL;

-- ===== subscriptions — على مستوى الطفل (family_id مرجع للدمج/الإخفاء/الدفع على مستوى الأسرة — مش نسخة بيانات).
-- end_date = أول يوم مبقاش فيه نشط (exclusive): نشط يوم D لو start_date <= D و (end_date فاضي أو D < end_date).
-- تغيير الباقة/المدرس/الجدول = سطر جديد بيقفل القديم (end_date + status=stopped + stop_reason_key='changed') ويشاور عليه.
CREATE TABLE subscriptions (
  id                        TEXT PRIMARY KEY,
  child_id                  TEXT NOT NULL REFERENCES children (id),
  family_id                 TEXT NOT NULL REFERENCES families (id),
  teacher_id                TEXT NOT NULL REFERENCES teachers (id),
  package_id                TEXT NOT NULL REFERENCES packages (id),
  price_list_id             TEXT REFERENCES price_list (id),        -- فاضي للمستورد اللي سعره مش في القائمة (مهمة ٨)
  agreed_amount             INTEGER NOT NULL CHECK (typeof(agreed_amount) = 'integer' AND agreed_amount >= 0),  -- snapshot
  currency                  TEXT NOT NULL CHECK (currency IN ('USD', 'EGP')),
  source                    TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
  status                    TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'stopped')),
  start_date                TEXT NOT NULL CHECK (date(start_date) IS start_date),
  end_date                  TEXT CHECK (end_date IS NULL OR (date(end_date) IS end_date AND end_date >= start_date)),
  paused_at                 TEXT,
  pause_return_date         TEXT CHECK (pause_return_date IS NULL OR date(pause_return_date) IS pause_return_date),
  stop_reason_key           TEXT,
  replaces_subscription_id  TEXT REFERENCES subscriptions (id),
  schedule_tz               TEXT NOT NULL,                          -- منطقة الجدول (واحدة لكل اشتراك)
  lessons_generated_until   TEXT CHECK (lessons_generated_until IS NULL OR date(lessons_generated_until) IS lessons_generated_until),
  created_at                TEXT NOT NULL,
  created_by                TEXT,
  updated_at                TEXT NOT NULL,
  deleted_at                TEXT,
  CHECK (status <> 'stopped' OR (stop_reason_key IS NOT NULL AND end_date IS NOT NULL)),
  CHECK (status <> 'paused' OR pause_return_date IS NOT NULL)
);
CREATE INDEX idx_subscriptions_child ON subscriptions (child_id);
CREATE INDEX idx_subscriptions_family ON subscriptions (family_id);
CREATE INDEX idx_subscriptions_teacher_status ON subscriptions (teacher_id, status);
CREATE INDEX idx_subscriptions_package ON subscriptions (package_id);
CREATE INDEX idx_subscriptions_price ON subscriptions (price_list_id);
CREATE INDEX idx_subscriptions_start ON subscriptions (start_date);
CREATE INDEX idx_subscriptions_end ON subscriptions (end_date);
CREATE INDEX idx_subscriptions_status_return ON subscriptions (status, pause_return_date);
CREATE UNIQUE INDEX uq_subscriptions_replaces ON subscriptions (replaces_subscription_id) WHERE replaces_subscription_id IS NOT NULL;

-- ===== schedules — الجدول الأسبوعي (متكرر): weekday + start_local بتوقيت tz، والمدة من الباقة.
CREATE TABLE schedules (
  id               TEXT PRIMARY KEY,
  subscription_id  TEXT NOT NULL REFERENCES subscriptions (id),
  weekday          INTEGER NOT NULL CHECK (typeof(weekday) = 'integer' AND weekday BETWEEN 0 AND 6),
  start_local      TEXT NOT NULL CHECK (start_local GLOB '[0-2][0-9]:[0-5][0-9]' AND start_local < '24:00'),
  tz               TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  created_by       TEXT,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT
);
CREATE INDEX idx_schedules_subscription ON schedules (subscription_id);

-- ===== lessons — الحصص الفعلية. الحضور = status (مفيش جدول attendance). teacher_id = اللي أدّاها فعلًا (ممكن بديل).
-- المتولدة من جدول: schedule_id + local_date (تاريخ الحصة بتوقيت الجدول) — UNIQUE عشان التوليد ميكررش.
CREATE TABLE lessons (
  id                 TEXT PRIMARY KEY,
  subscription_id    TEXT NOT NULL REFERENCES subscriptions (id),
  family_id          TEXT NOT NULL REFERENCES families (id),
  schedule_id        TEXT REFERENCES schedules (id),
  local_date         TEXT CHECK (local_date IS NULL OR date(local_date) IS local_date),
  teacher_id         TEXT NOT NULL REFERENCES teachers (id),
  starts_at          TEXT NOT NULL CHECK (typeof(starts_at) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', starts_at) IS starts_at),
  duration_min       INTEGER NOT NULL CHECK (duration_min IN (30, 45, 60)),
  status             TEXT NOT NULL DEFAULT 'scheduled'
                       CHECK (status IN ('scheduled', 'held', 'student_absent', 'teacher_absent', 'cancelled', 'rescheduled')),
  changed_by_party   TEXT CHECK (changed_by_party IS NULL OR changed_by_party IN ('family', 'teacher', 'academy')),
  rescheduled_to_id  TEXT REFERENCES lessons (id),
  makeup_of_id       TEXT REFERENCES lessons (id),
  note               TEXT,                       -- نص حر ← شخصي (بيتمسح بإخفاء هوية الأسرة)
  created_at         TEXT NOT NULL,
  created_by         TEXT,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT,
  CHECK (status NOT IN ('cancelled', 'rescheduled') OR changed_by_party IS NOT NULL),
  CHECK (status <> 'rescheduled' OR rescheduled_to_id IS NOT NULL),
  CHECK ((schedule_id IS NULL) = (local_date IS NULL))
);
CREATE INDEX idx_lessons_teacher_starts ON lessons (teacher_id, starts_at);
CREATE INDEX idx_lessons_subscription_starts ON lessons (subscription_id, starts_at);
CREATE INDEX idx_lessons_family ON lessons (family_id);
CREATE INDEX idx_lessons_schedule ON lessons (schedule_id);
CREATE INDEX idx_lessons_status_starts ON lessons (status, starts_at);
CREATE INDEX idx_lessons_rescheduled_to ON lessons (rescheduled_to_id);
CREATE INDEX idx_lessons_makeup ON lessons (makeup_of_id);
CREATE UNIQUE INDEX uq_lessons_schedule_date ON lessons (schedule_id, local_date) WHERE schedule_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_lessons_rescheduled_to ON lessons (rescheduled_to_id) WHERE rescheduled_to_id IS NOT NULL;

-- مفيش اشتراك أو حصة جديدة على كارت ممسوح/مدموج أو متخفي (نفس 0011/0012/0014).
CREATE TRIGGER subscriptions_family_closed BEFORE INSERT ON subscriptions
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

CREATE TRIGGER lessons_family_closed BEFORE INSERT ON lessons
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

-- كارت متخفي: ملاحظة الحصة (نص حر) لازم تفضل ممسوحة — '[REDACTED]' أو NULL.
CREATE TRIGGER lessons_anonymized_update BEFORE UPDATE ON lessons
WHEN NEW.note IS NOT NULL AND NEW.note <> '[REDACTED]'
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== seed الباقات (مرة واحدة: ids ثابتة + INSERT OR IGNORE — تشغيله تاني مبيكررش).
-- الهيكل بس (المدة × عدد الحصص في الأسبوع) — من غير أي سعر. TODO(§١٤ س٥): المالك يأكد الباقات الفعلية.
INSERT OR IGNORE INTO packages (id, key, lesson_minutes, lessons_per_week, active, created_at, created_by, updated_at)
SELECT 'pkg_m' || m.v || '_w' || w.v, 'm' || m.v || '_w' || w.v, m.v, w.v, 1, '2026-11-25T00:00:00.000Z', 'migration:0016', '2026-11-25T00:00:00.000Z'
FROM (SELECT 30 AS v UNION ALL SELECT 45 UNION ALL SELECT 60) m,
     (SELECT 1 AS v UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) w;
