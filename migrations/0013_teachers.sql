-- 0013_teachers: مهمة ٥ — المدرسين والإتاحة (وحدة teachers).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK.
-- المواعيد المتكررة (الإتاحة) = وقت محلي + منطقة IANA، وبتتحول لـ UTC لكل تاريخ لوحده (CLAUDE.md §٧ قاعدة ٤).
-- مفيش بيانات حقيقية هنا، ومفيش أي أجر (القيمة TODO لحد §١٤ س١٠).

-- ===== teachers — ملف المدرس. user_id فاضي لحد ما يتعمله حساب (١ : ١ مع users).
CREATE TABLE teachers (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT REFERENCES users (id),
  name                TEXT NOT NULL CHECK (length(trim(name)) > 0),
  gender              TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  subjects            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(subjects) AND json_type(subjects) = 'array'),    -- مفاتيح teachers/keys.ts
  languages           TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(languages) AND json_type(languages) = 'array'),  -- مفاتيح teachers/keys.ts
  max_weekly_minutes  INTEGER NOT NULL CHECK (typeof(max_weekly_minutes) = 'integer' AND max_weekly_minutes > 0 AND max_weekly_minutes <= 10080),
  active              INTEGER NOT NULL DEFAULT 1 CHECK (typeof(active) = 'integer' AND active IN (0, 1)),
  created_at          TEXT NOT NULL,
  created_by          TEXT,
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT
);
CREATE INDEX idx_teachers_user ON teachers (user_id);
-- حساب واحد ← ملف مدرس واحد بس (المدرس بيشوف بياناته بالـ user_id).
CREATE UNIQUE INDEX uq_teachers_user ON teachers (user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;

-- ===== teacher_availability — الإتاحة الأسبوعية. weekday = يوم الأسبوع بتوقيت tz (0 = الحد … 6 = السبت).
-- end_local '24:00' = لآخر اليوم. فترة بتعدي نص الليل = سطرين (٢٢:٠٠–٢٤:٠٠ + ٠٠:٠٠–٠٢:٠٠ اليوم اللي بعده)،
-- الـ API بيقسمها لوحده في batch واحد. منطقة واحدة لكل مدرس (الـ service + tx.assert).
CREATE TABLE teacher_availability (
  id           TEXT PRIMARY KEY,
  teacher_id   TEXT NOT NULL REFERENCES teachers (id),
  weekday      INTEGER NOT NULL CHECK (typeof(weekday) = 'integer' AND weekday BETWEEN 0 AND 6),
  start_local  TEXT NOT NULL CHECK (typeof(start_local) = 'text' AND start_local GLOB '[0-2][0-9]:[0-5][0-9]' AND start_local < '24:00'),
  end_local    TEXT NOT NULL CHECK (typeof(end_local) = 'text' AND end_local GLOB '[0-2][0-9]:[0-5][0-9]' AND end_local <= '24:00'),
  tz           TEXT NOT NULL DEFAULT 'Africa/Cairo' CHECK (length(tz) > 0),
  created_at   TEXT NOT NULL,
  created_by   TEXT,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT,
  CHECK (end_local > start_local)
);
CREATE INDEX idx_teacher_availability_teacher ON teacher_availability (teacher_id, weekday);

-- ===== teacher_rates — أجر الساعة (الإدارة بس). سعر جديد = سطر جديد بتاريخ بداية (زي price_list).
-- rate_per_hour integer بالقرش/السنت — ممنوع float. TODO(§١٤ س١٠): القيمة، وهل بتتغير حسب المادة أو مدة الحصة.
CREATE TABLE teacher_rates (
  id              TEXT PRIMARY KEY,
  teacher_id      TEXT NOT NULL REFERENCES teachers (id),
  rate_per_hour   INTEGER NOT NULL CHECK (typeof(rate_per_hour) = 'integer' AND rate_per_hour >= 0),
  currency        TEXT NOT NULL CHECK (currency IN ('USD', 'EGP')),
  effective_from  TEXT NOT NULL CHECK (typeof(effective_from) = 'text' AND date(effective_from) IS effective_from),  -- تاريخ تقويمي صحيح YYYY-MM-DD
  created_at      TEXT NOT NULL,
  created_by      TEXT,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX idx_teacher_rates_teacher ON teacher_rates (teacher_id, effective_from);
CREATE UNIQUE INDEX uq_teacher_rates_from ON teacher_rates (teacher_id, currency, effective_from) WHERE deleted_at IS NULL;
