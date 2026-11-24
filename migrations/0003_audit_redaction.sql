-- 0003_audit_redaction: قرار المالك — «إخفاء الهوية» بيمسح الحقول الشخصية جوه snapshots الـ audit_log
-- (before_json/after_json)، وبيسيب السطر نفسه (مين، إمتى، إيه). ممنوع مسح أي سطر.
-- الطريق الوحيد للتعديل: redactAudit() في src/worker/audit-redaction.ts — بيفتح «تصريح» في audit_redactions
-- ويقفله في نفس الـ db.batch()، فأي UPDATE عادي برّا الطريق ده بيترفض من الداتابيز نفسها.

CREATE TABLE audit_redactions (
  id            TEXT PRIMARY KEY,
  targets_json  TEXT NOT NULL,                 -- ["<entity>:<entity_id>", ...] — السطور المسموح لمسها بس
  fields_json   TEXT NOT NULL,                 -- الحقول اللي بتتمسح
  reason        TEXT NOT NULL,
  requested_by  TEXT NOT NULL,                 -- ActorRef
  status        TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  rows_redacted INTEGER,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TRIGGER audit_redactions_no_delete BEFORE DELETE ON audit_redactions
BEGIN SELECT RAISE(ABORT, 'audit_redactions is append-only'); END;
CREATE TRIGGER audit_redactions_close_only BEFORE UPDATE ON audit_redactions
WHEN NOT (OLD.status = 'open' AND NEW.status = 'closed' AND NEW.id = OLD.id
          AND NEW.targets_json = OLD.targets_json AND NEW.fields_json = OLD.fields_json)
BEGIN SELECT RAISE(ABORT, 'audit_redactions can only be closed'); END;

ALTER TABLE audit_log ADD COLUMN redaction_id TEXT REFERENCES audit_redactions (id);
ALTER TABLE audit_log ADD COLUMN redacted_at TEXT;
CREATE INDEX idx_audit_redaction ON audit_log (redaction_id);

-- UPDATE مسموح بس لو: فيه تصريح مفتوح بيغطي السطر ده بالظبط، ومفيش أي عمود هوية اتغير
-- (id, user_id, actor, entity, entity_id, action, request_id, at). المسح DELETE لسه ممنوع دايمًا.
DROP TRIGGER audit_log_no_update;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
WHEN NOT (
  NEW.redaction_id IS NOT NULL
  AND NEW.redaction_id IS NOT OLD.redaction_id
  AND EXISTS (
    SELECT 1 FROM audit_redactions r
    WHERE r.id = NEW.redaction_id AND r.status = 'open'
      AND EXISTS (SELECT 1 FROM json_each(r.targets_json) t WHERE t.value = OLD.entity || ':' || OLD.entity_id)
  )
  AND NEW.id = OLD.id AND NEW.user_id IS OLD.user_id AND NEW.actor = OLD.actor
  AND NEW.entity = OLD.entity AND NEW.entity_id = OLD.entity_id AND NEW.action = OLD.action
  AND NEW.request_id IS OLD.request_id AND NEW.at = OLD.at
)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
