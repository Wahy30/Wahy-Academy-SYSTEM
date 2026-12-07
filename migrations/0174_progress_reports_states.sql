-- تقارير التقدم: حالتين منفصلتين (محتوى + إرسال)، اعتماد المشرف الأكاديمي، ونسخ مصححة موثّقة.
-- إعادة بناء الجدول لازمة: `UNIQUE (subscription_id, month)` في 0087 بيمنع وجود نسخة مصححة لنفس الشهر،
-- وSQLite مش بتشيل قيد UNIQUE بـALTER. مفيش أي foreign key ولا view في السكيما بيشاور على الجدول
-- (الفهارس والترiggerين كلهم جوّه 0087 وبيتعادوا هنا).
-- العمود `status` القديم بيتشال خالص: الحالتين بقوا محتوى (draft/approved) وإرسال (not_sent/sent/failed)،
-- ومفيش عمود مشتق يتزامن معاهم.

CREATE TABLE progress_reports_new (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES subscriptions (id),
  family_id TEXT NOT NULL REFERENCES families (id),
  child_id TEXT NOT NULL REFERENCES children (id),
  teacher_id TEXT NOT NULL REFERENCES teachers (id),
  month TEXT NOT NULL CHECK (month GLOB '[2-9][0-9][0-9][0-9]-[01][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  memorized_from TEXT CHECK (memorized_from IS NULL OR length(memorized_from) <= 80),
  memorized_to TEXT CHECK (memorized_to IS NULL OR length(memorized_to) <= 80),
  level_key TEXT,
  rating INTEGER NOT NULL CHECK (typeof(rating) = 'integer' AND rating BETWEEN 1 AND 5),
  surah_completed INTEGER NOT NULL DEFAULT 0 CHECK (surah_completed IN (0, 1)),
  teacher_notes TEXT CHECK (teacher_notes IS NULL OR length(teacher_notes) <= 1000),
  -- المحتوى الجديد: إجباري عند الاعتماد، ومش إجباري وقت حفظ المسودة
  support_points TEXT CHECK (support_points IS NULL OR length(support_points) <= 1000),
  next_month_plan TEXT CHECK (next_month_plan IS NULL OR length(next_month_plan) <= 1000),
  -- snapshot الأرقام اللي النظام بيسحبها من الحصص وقت الكتابة (المدرس مش بيكتبها)
  attendance_json TEXT CHECK (attendance_json IS NULL OR json_valid(attendance_json)),
  metrics_json TEXT CHECK (metrics_json IS NULL OR json_valid(metrics_json)),
  content_state TEXT NOT NULL DEFAULT 'draft' CHECK (content_state IN ('draft', 'approved')),
  send_state TEXT NOT NULL DEFAULT 'not_sent' CHECK (send_state IN ('not_sent', 'sent', 'failed')),
  approved_by TEXT,
  approved_at TEXT,
  send_error TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  sent_to_parent_at TEXT,
  sent_by TEXT,
  message_id TEXT,
  -- النسخ: التصحيح = صف جديد موثّق، والنسخة القديمة بتتقفل بـsuperseded_by_id ومبتتعدلش
  version INTEGER NOT NULL DEFAULT 1 CHECK (typeof(version) = 'integer' AND version >= 1),
  -- supersedes_id: الـFK بيتأكد إن النسخة القديمة موجودة. superseded_by_id: مؤشر بس من غير FK،
  -- لأن قفل القديمة وكتابة الجديدة بيحصلوا في نفس الترنزاكشن والاتنين مش ممكن يتأكدوا لحظيًا (الترتيب دائري).
  -- ⚠ شرط مش اختياري: أي تصحيح لازم يقفل القديمة (superseded_by_id) ويضيف الجديدة في **نفس الترنزاكشن**،
  -- وبالترتيب ده (قفل الأول ثم إضافة) لأن الفهرس الحيّ بيسمح بصف واحد لكل (اشتراك، شهر).
  supersedes_id TEXT REFERENCES progress_reports (id),
  superseded_by_id TEXT,
  correction_reason TEXT CHECK (correction_reason IS NULL OR length(correction_reason) <= 500),
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (supersedes_id IS NULL OR version > 1),
  CHECK (supersedes_id IS NULL OR correction_reason IS NOT NULL)
);

INSERT INTO progress_reports_new (
  id, subscription_id, family_id, child_id, teacher_id, month, memorized_from, memorized_to, level_key, rating, surah_completed, teacher_notes,
  content_state, send_state, approved_by, approved_at, submitted_at, reviewed_by, reviewed_at, sent_to_parent_at, sent_by, message_id,
  created_at, created_by, updated_at, deleted_at
)
SELECT
  id, subscription_id, family_id, child_id, teacher_id, month, memorized_from, memorized_to, level_key, rating, surah_completed, teacher_notes,
  CASE status WHEN 'submitted' THEN 'draft' ELSE 'approved' END,
  CASE status WHEN 'sent' THEN 'sent' ELSE 'not_sent' END,
  reviewed_by, reviewed_at, submitted_at, reviewed_by, reviewed_at, sent_to_parent_at, sent_by, message_id,
  created_at, created_by, updated_at, deleted_at
FROM progress_reports;

DROP TABLE progress_reports;
ALTER TABLE progress_reports_new RENAME TO progress_reports;

-- نسخة حيّة واحدة لكل (اشتراك، شهر): التصحيح نسخة جديدة، والأولى بتتقفل بـsuperseded_by_id.
CREATE UNIQUE INDEX ux_progress_reports_live ON progress_reports (subscription_id, month) WHERE superseded_by_id IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_progress_reports_family ON progress_reports (family_id);
CREATE INDEX idx_progress_reports_child ON progress_reports (child_id);
CREATE INDEX idx_progress_reports_teacher_month ON progress_reports (teacher_id, month);
CREATE INDEX idx_progress_reports_states ON progress_reports (content_state, send_state, month);
-- فلتر الإرسال لوحده (متبعتش/اتبعت/فشل) مبيقدرش يستخدم الفهرس اللي فوق لأن content_state أوله (مراجعة H).
CREATE INDEX idx_progress_reports_send_state ON progress_reports (send_state, month);
CREATE INDEX idx_progress_reports_supersedes ON progress_reports (supersedes_id);

CREATE TRIGGER progress_reports_family_closed BEFORE INSERT ON progress_reports
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
-- نفس حارس 0087 بالحرف، وبيغطي كمان النصوص الحرة الجديدة (نقاط الدعم، خطة الشهر الجاي، سبب التصحيح).
CREATE TRIGGER progress_reports_anonymized_update BEFORE UPDATE ON progress_reports
WHEN ((NEW.teacher_notes IS NOT NULL AND NEW.teacher_notes <> '[REDACTED]')
   OR (NEW.support_points IS NOT NULL AND NEW.support_points <> '[REDACTED]')
   OR (NEW.next_month_plan IS NOT NULL AND NEW.next_month_plan <> '[REDACTED]')
   OR (NEW.correction_reason IS NOT NULL AND NEW.correction_reason <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
