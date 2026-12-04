-- تدقيق ٣٢ H1: سجل إزالات معلّقة دائم لجماهير ميتا. الإزالة التعويضية بتحتفظ بـ audience_id
-- والهاشات المرفوعة فعلًا في نفس معاملة تأكيد الرفع، وعامل الإزالة بيستنزفها مهما كانت حالة
-- سجل الأعضاء (أول رفع لأسرة أو صف متُومبستون مفيش صف نشط يتسترجع منه الدليل).
CREATE TABLE meta_pending_removals (
  id TEXT PRIMARY KEY,
  audience_id TEXT NOT NULL,
  member_hash TEXT NOT NULL CHECK (length(member_hash) = 64 AND member_hash NOT GLOB '*[^0-9a-f]*'),
  em_hash TEXT CHECK (em_hash IS NULL OR (length(em_hash) = 64 AND em_hash NOT GLOB '*[^0-9a-f]*')),
  ph_hash TEXT CHECK (ph_hash IS NULL OR (length(ph_hash) = 64 AND ph_hash NOT GLOB '*[^0-9a-f]*')),
  reason TEXT NOT NULL CHECK (reason IN ('suppression_race', 'upload_race_lost')),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (typeof(attempts) = 'integer' AND attempts >= 0),
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 120)
);
CREATE INDEX idx_meta_pending_removals_open ON meta_pending_removals (completed_at, audience_id);
