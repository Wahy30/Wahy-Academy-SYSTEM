-- 0014_trials: مهمة ٦ — التجارب (وحدة trials).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK وعمود تاريخ بيتفلتر.
-- التجربة بتحصل مرة واحدة ← starts_at بـ UTC (CLAUDE.md §٧ قاعدة ٤). مفيش بيانات حقيقية هنا.

CREATE TABLE trials (
  id                       TEXT PRIMARY KEY,
  child_id                 TEXT NOT NULL REFERENCES children (id),
  family_id                TEXT NOT NULL REFERENCES families (id),
  teacher_id               TEXT NOT NULL REFERENCES teachers (id),
  -- ISO-8601 UTC بالشكل الثابت YYYY-MM-DDTHH:MM:SS.sssZ (المقارنة كنص صح).
  starts_at                TEXT NOT NULL CHECK (typeof(starts_at) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', starts_at) IS starts_at),
  duration_min             INTEGER NOT NULL CHECK (typeof(duration_min) = 'integer' AND duration_min BETWEEN 15 AND 120),
  status                   TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'attended', 'no_show', 'rescheduled', 'cancelled')),
  rescheduled_from_id      TEXT REFERENCES trials (id),
  group_link_sent_at       TEXT,
  group_joined_at          TEXT,
  report_level             TEXT,                 -- مفتاح من CHILD_LEVEL_KEYS (families/keys.ts)
  report_plan              TEXT,                 -- نص حر من المدرس ← شخصي (بيتمسح بإخفاء هوية الأسرة)
  report_lessons_per_week  INTEGER CHECK (report_lessons_per_week IS NULL OR (typeof(report_lessons_per_week) = 'integer' AND report_lessons_per_week BETWEEN 1 AND 7)),
  report_submitted_at      TEXT,
  offer_sent_at            TEXT,
  created_at               TEXT NOT NULL,
  created_by               TEXT,
  updated_at               TEXT NOT NULL,
  deleted_at               TEXT
);
CREATE INDEX idx_trials_teacher_starts ON trials (teacher_id, starts_at);
CREATE INDEX idx_trials_family ON trials (family_id);
CREATE INDEX idx_trials_child ON trials (child_id);
CREATE INDEX idx_trials_status_starts ON trials (status, starts_at);
CREATE INDEX idx_trials_created ON trials (created_at);
-- تجربة واحدة بس تتحجز مكان تجربة اتأجلت/محضرتش (إعادة الحجز مرة واحدة لكل تجربة).
CREATE UNIQUE INDEX uq_trials_rescheduled_from ON trials (rescheduled_from_id) WHERE rescheduled_from_id IS NOT NULL;

-- مفيش تجربة جديدة على كارت ممسوح/مدموج أو متخفي (نفس 0011/0012 — سباق مع الدمج أو الإخفاء ← الـ batch كله يترفض).
CREATE TRIGGER trials_family_closed BEFORE INSERT ON trials
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

-- كارت متخفي: خطة المدرس (نص حر) لازم تفضل ممسوحة — قيمة الإخفاء بس ('[REDACTED]') أو NULL.
CREATE TRIGGER trials_anonymized_update BEFORE UPDATE ON trials
WHEN NEW.report_plan IS NOT NULL AND NEW.report_plan <> '[REDACTED]'
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
