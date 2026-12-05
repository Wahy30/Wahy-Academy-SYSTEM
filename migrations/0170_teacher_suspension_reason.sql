-- 0170: تعليق الطوارئ بيتسجّل لكل تعليق — مربوط بحساب أو لأ — ومعاه السبب والملاحظة ومين عمله.
-- قبل كده: user_id كان NOT NULL، فالمدرس اللي مش مربوط بحساب كان بيتعلّق من غير أي سطر سجل (تعليق بدون أثر).
-- إعادة بناء الجدول (SQLite مبتشيلش NOT NULL بـ ALTER): نفس الأعمدة + user_id يقبل NULL + reason_key/note/actor.
-- الأعمدة الجديدة ثابتة زي باقي السطر (append-only): الـlift_only trigger بيرفض أي تغيير فيها.
CREATE TABLE teacher_suspensions_0170 (
  id            TEXT PRIMARY KEY,
  teacher_id    TEXT NOT NULL REFERENCES teachers (id),
  user_id       TEXT REFERENCES users (id),
  suspended_at  TEXT NOT NULL,
  lifted_at     TEXT,
  reason_key    TEXT,
  note          TEXT,
  actor         TEXT,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
INSERT INTO teacher_suspensions_0170 (id, teacher_id, user_id, suspended_at, lifted_at, created_at, created_by, updated_at, deleted_at)
  SELECT id, teacher_id, user_id, suspended_at, lifted_at, created_at, created_by, updated_at, deleted_at FROM teacher_suspensions;
DROP TRIGGER teacher_suspensions_no_delete;
DROP TRIGGER teacher_suspensions_lift_only;
DROP TRIGGER core_teacher_suspensions_no_replace;
DROP TABLE teacher_suspensions;
ALTER TABLE teacher_suspensions_0170 RENAME TO teacher_suspensions;
CREATE INDEX idx_teacher_suspensions_user ON teacher_suspensions (user_id, suspended_at);
CREATE INDEX idx_teacher_suspensions_teacher ON teacher_suspensions (teacher_id);
CREATE TRIGGER teacher_suspensions_no_delete BEFORE DELETE ON teacher_suspensions
BEGIN SELECT RAISE(ABORT, 'teacher_suspensions_append_only'); END;
CREATE TRIGGER teacher_suspensions_lift_only BEFORE UPDATE ON teacher_suspensions
WHEN NEW.id IS NOT OLD.id OR NEW.teacher_id IS NOT OLD.teacher_id OR NEW.user_id IS NOT OLD.user_id
  OR NEW.suspended_at IS NOT OLD.suspended_at OR NEW.deleted_at IS NOT OLD.deleted_at
  OR NEW.reason_key IS NOT OLD.reason_key OR NEW.note IS NOT OLD.note OR NEW.actor IS NOT OLD.actor
  OR OLD.lifted_at IS NOT NULL OR NEW.lifted_at IS NULL
BEGIN SELECT RAISE(ABORT, 'teacher_suspensions_append_only'); END;
CREATE TRIGGER core_teacher_suspensions_no_replace BEFORE INSERT ON teacher_suspensions
WHEN EXISTS(SELECT 1 FROM teacher_suspensions x WHERE x.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'core_teacher_suspension_immutable'); END;
