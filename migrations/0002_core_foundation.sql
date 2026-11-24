-- 0002_core_foundation: مهمة ١ — outbox + idempotency + audit + jobs + tasks (للتنبيهات).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK وعمود تاريخ بيتفلتر.

-- ===== events (outbox) — الكاتب: الـ service صاحب التغيير، في نفس db.batch() =====
CREATE TABLE events (
  id            TEXT PRIMARY KEY,                 -- ulid
  name          TEXT NOT NULL,                    -- EventName (src/contracts/events.ts)
  payload_json  TEXT NOT NULL,
  emitted_by    TEXT NOT NULL,                    -- ActorRef
  at            TEXT NOT NULL,                    -- ISO-8601 UTC
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error    TEXT,
  locked_until  TEXT,                             -- lease عشان الـ waitUntil والـ Cron ميشتغلوش على نفس الحدث في نفس الوقت
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_events_status_attempts ON events (status, attempts);
CREATE INDEX idx_events_at ON events (at);
CREATE INDEX idx_events_name ON events (name);

-- ===== event_handlers_done — idempotency: كل (حدث، handler) مرة واحدة بس =====
CREATE TABLE event_handlers_done (
  event_id  TEXT NOT NULL REFERENCES events (id),
  handler   TEXT NOT NULL,                        -- <module>.<handler>
  at        TEXT NOT NULL,
  UNIQUE (event_id, handler)
);

-- ===== audit_log — append-only =====
CREATE TABLE audit_log (
  id           TEXT PRIMARY KEY,
  user_id      TEXT,                              -- users.id (FK مع جدول users — مهمة ٢)؛ NULL لو الكاتب مش مستخدم
  actor        TEXT NOT NULL,                     -- ActorRef: user:/service:/handler:/job:/cron:
  entity       TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  action       TEXT NOT NULL,
  before_json  TEXT,
  after_json   TEXT,
  request_id   TEXT,
  at           TEXT NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_log (entity, entity_id);
CREATE INDEX idx_audit_at ON audit_log (at);
CREATE INDEX idx_audit_user ON audit_log (user_id);

-- ممنوع أي تعديل أو مسح — حتى من غير route.
-- TODO(§١١ إخفاء الهوية): إجراء «طلب مسح بيانات» هيحتاج قرار: هل بيمسح before/after_json القديمة؟ لو آه، يتعمل بـ migration/إجراء إداري مراجَع، مش route.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- ===== jobs — شغل تقيل مقسم دفعات، الـ Cron بيكمل دفعة كل مرة =====
CREATE TABLE jobs (
  id            TEXT PRIMARY KEY,
  type          TEXT NOT NULL,
  payload_json  TEXT,
  cursor        TEXT,
  status        TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  progress      INTEGER NOT NULL DEFAULT 0,
  attempts      INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  locked_until  TEXT,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_jobs_status ON jobs (status, created_at);

-- ===== tasks — شكل CLAUDE.md §٦. وحدة tasks (مهمة ١١) هي صاحبته.
-- اتعمل هنا بدري لأن معيار مهمة ١ محتاج «مهمة تنبيه» لما حدث يفشل نهائي.
-- TODO(task 11): FK على family_id/subscription_id/teacher_id/assignee_id/template_id لما الجداول دي تتعمل
-- (SQLite محتاج rebuild للجدول عشان يضيف FK).
CREATE TABLE tasks (
  id               TEXT PRIMARY KEY,
  scope            TEXT NOT NULL CHECK (scope IN ('family', 'teacher', 'system')),
  family_id        TEXT,
  subscription_id  TEXT,
  teacher_id       TEXT,
  type_key         TEXT NOT NULL,
  title            TEXT NOT NULL,
  due_at           TEXT NOT NULL,
  assignee_id      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  template_id      TEXT,
  dedupe_key       TEXT UNIQUE,
  created_at       TEXT NOT NULL,
  created_by       TEXT,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT,
  CHECK (scope <> 'family' OR family_id IS NOT NULL),
  CHECK (scope <> 'teacher' OR teacher_id IS NOT NULL)
);
CREATE INDEX idx_tasks_status_due ON tasks (status, due_at);
CREATE INDEX idx_tasks_assignee ON tasks (assignee_id);
CREATE INDEX idx_tasks_family ON tasks (family_id);
CREATE INDEX idx_tasks_subscription ON tasks (subscription_id);
CREATE INDEX idx_tasks_teacher ON tasks (teacher_id);
CREATE INDEX idx_tasks_template ON tasks (template_id);
