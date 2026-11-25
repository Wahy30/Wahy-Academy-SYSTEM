-- 0017_subscriptions_review: مراجعة PR #8 (مهمة ٧) + قرار المالك (نوفمبر ٢٠٢٦). مفيش بيانات حقيقية ولا أسعار هنا.

-- ===== الباقات: ١٢ بس بتتباع (٣٠/٤٥/٦٠ × ٢،٣،٤،٥ في الأسبوع). باقات الحصة الواحدة في الأسبوع بتتقفل (active=0) —
-- مبتتمسحش، والـ ids والمفاتيح بتفضل محجوزة. مدة/عدد حصص باقة موجودة ممنوع يتغير (باقة جديدة بدلها)، والمسح ممنوع.
UPDATE packages SET active = 0, updated_at = '2026-11-25T12:00:00.000Z' WHERE lessons_per_week = 1 AND active = 1;

CREATE TRIGGER packages_shape_locked BEFORE UPDATE OF lesson_minutes, lessons_per_week, key ON packages
WHEN NEW.lesson_minutes IS NOT OLD.lesson_minutes OR NEW.lessons_per_week IS NOT OLD.lessons_per_week OR NEW.key IS NOT OLD.key
BEGIN SELECT RAISE(ABORT, 'package_shape_locked'); END;

CREATE TRIGGER packages_no_delete BEFORE DELETE ON packages
BEGIN SELECT RAISE(ABORT, 'package_no_delete'); END;

-- ===== ملاحظة اختيارية على الإيقاف والإيقاف المؤقت — نص حر ← شخصي (privacy.ts)، حد أقصى ٥٠٠ حرف،
-- بتتمسح بإخفاء الهوية، والـ trigger بيمنع رجوع قيمة حقيقية على كارت متخفي. الأحداث بتشيل ids ومفاتيح بس.
ALTER TABLE subscriptions ADD COLUMN stop_note TEXT CHECK (stop_note IS NULL OR length(stop_note) <= 500);
ALTER TABLE subscriptions ADD COLUMN pause_note TEXT CHECK (pause_note IS NULL OR length(pause_note) <= 500);

CREATE TRIGGER subscriptions_anonymized_update BEFORE UPDATE ON subscriptions
WHEN ((NEW.stop_note IS NOT NULL AND NEW.stop_note <> '[REDACTED]') OR (NEW.pause_note IS NOT NULL AND NEW.pause_note <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== lesson_conflicts (M-03): حصة متولدة اتخطت لأن المدرس أو الطفل مشغول وقتها — بتتسجل هنا بدل ما تضيع،
-- وبتطلع مهمة للتنسيق (lesson.generationConflict). الحل: حصة تعويض، أو إعادة التوليد في ميعادها، أو تجاهل — atomic.
-- UNIQUE(schedule_id, local_date): تضارب واحد لكل (جدول، تاريخ). الاشتراك وقف/اتغير/اتوقف مؤقتًا ← المفتوح بيتلغي.
CREATE TABLE lesson_conflicts (
  id                  TEXT PRIMARY KEY,
  subscription_id     TEXT NOT NULL REFERENCES subscriptions (id),
  family_id           TEXT NOT NULL REFERENCES families (id),
  schedule_id         TEXT NOT NULL REFERENCES schedules (id),
  local_date          TEXT NOT NULL CHECK (date(local_date) IS local_date),
  teacher_id          TEXT NOT NULL REFERENCES teachers (id),
  starts_at           TEXT NOT NULL CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', starts_at) IS starts_at),
  duration_min        INTEGER NOT NULL CHECK (duration_min IN (30, 45, 60)),
  reason_key          TEXT NOT NULL CHECK (reason_key IN ('teacher_busy', 'child_busy', 'both_busy', 'teacher_unavailable')),
  status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'cancelled')),
  opened_at           TEXT NOT NULL,
  resolution_key      TEXT CHECK (resolution_key IS NULL OR resolution_key IN ('makeup', 'regenerated', 'dismissed', 'subscription_closed', 'family_anonymized')),
  resolved_lesson_id  TEXT REFERENCES lessons (id),
  resolved_at         TEXT,
  resolved_by         TEXT,
  note                TEXT CHECK (note IS NULL OR length(note) <= 500),   -- نص حر ← شخصي
  created_at          TEXT NOT NULL,
  created_by          TEXT,
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT,
  CHECK (status = 'open' OR (resolution_key IS NOT NULL AND resolved_at IS NOT NULL)),
  CHECK (resolution_key IS NOT 'makeup' AND resolution_key IS NOT 'regenerated' OR resolved_lesson_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_lesson_conflicts_schedule_date ON lesson_conflicts (schedule_id, local_date);
CREATE UNIQUE INDEX uq_lesson_conflicts_resolved_lesson ON lesson_conflicts (resolved_lesson_id) WHERE resolved_lesson_id IS NOT NULL;
CREATE INDEX idx_lesson_conflicts_subscription_status ON lesson_conflicts (subscription_id, status);
CREATE INDEX idx_lesson_conflicts_family ON lesson_conflicts (family_id);
CREATE INDEX idx_lesson_conflicts_teacher ON lesson_conflicts (teacher_id);
CREATE INDEX idx_lesson_conflicts_status_starts ON lesson_conflicts (status, starts_at);

CREATE TRIGGER lesson_conflicts_family_closed BEFORE INSERT ON lesson_conflicts
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

CREATE TRIGGER lesson_conflicts_anonymized_update BEFORE UPDATE ON lesson_conflicts
WHEN NEW.note IS NOT NULL AND NEW.note <> '[REDACTED]'
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== H-03 (مراجعة PR #8 التالتة والرابعة): سجل تعليق الطوارئ على مستوى الحساب — سطر لكل (تعليق، حساب)، مبيتكتبش فوقه.
-- core بتقراه في الدخول والجلسة: أي جلسة للحساب اتعملت قبل (أو في لحظة) أي تعليق ليه ← ميتة للأبد؛ والدخول ممنوع طول ما فيه
-- تعليق متشالش (lifted_at IS NULL). نقل الملف لحساب تاني أو تعليق تاني مبيمسحش ولا يغيّر سطر قديم (append-only بالـ triggers).
-- الكاتب الوحيد: وحدة teachers (التعليق بيضيف السطر في نفس batch قفل الملف؛ تفعيل الملف بيرفع تعليق حسابه الحالي بس).
CREATE TABLE teacher_suspensions (
  id            TEXT PRIMARY KEY,
  teacher_id    TEXT NOT NULL REFERENCES teachers (id),
  user_id       TEXT NOT NULL REFERENCES users (id),
  suspended_at  TEXT NOT NULL,
  lifted_at     TEXT,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_teacher_suspensions_user ON teacher_suspensions (user_id, suspended_at);
CREATE INDEX idx_teacher_suspensions_teacher ON teacher_suspensions (teacher_id);

CREATE TRIGGER teacher_suspensions_no_delete BEFORE DELETE ON teacher_suspensions
BEGIN SELECT RAISE(ABORT, 'teacher_suspensions_append_only'); END;

CREATE TRIGGER teacher_suspensions_lift_only BEFORE UPDATE ON teacher_suspensions
WHEN NEW.id IS NOT OLD.id OR NEW.teacher_id IS NOT OLD.teacher_id OR NEW.user_id IS NOT OLD.user_id
  OR NEW.suspended_at IS NOT OLD.suspended_at OR NEW.deleted_at IS NOT OLD.deleted_at
  OR OLD.lifted_at IS NOT NULL OR NEW.lifted_at IS NULL
BEGIN SELECT RAISE(ABORT, 'teacher_suspensions_append_only'); END;
