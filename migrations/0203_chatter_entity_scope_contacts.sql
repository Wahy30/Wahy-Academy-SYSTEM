-- 0203 (٨ ديسمبر ٢٠٢٦): المجموعة الأولى من الأنواع الجديدة — أرقام الأسرة ولينكات الدفع والمهام.
-- SQLite مش بيعمل ALTER على CHECK، فالجدولين بيتعاد بناؤهم بنفس الأعمدة والفهارس والـtriggers،
-- والصفوف بتتنسخ زي ما هي: مفيش صف بيتعدل أو بيتشال، ومفيش عمود بيتغير.
DROP TRIGGER IF EXISTS entity_messages_no_update;
DROP TRIGGER IF EXISTS entity_messages_no_delete;
ALTER TABLE entity_messages RENAME TO entity_messages_0201;
CREATE TABLE entity_messages (
  id            TEXT PRIMARY KEY NOT NULL,
  entity_type   TEXT NOT NULL CHECK (entity_type IN (
    'invoice','invoice_draft','family','child','subscription','trial','teacher','payment','credit_note',
    'expense','payroll_payment','staff_member','user','settings','period_lock','reconciliation_item',
    'journal_entry','lesson','old_chat','payment_link','family_contact','task')),
  entity_id     TEXT NOT NULL CHECK (length(entity_id) BETWEEN 1 AND 64),
  kind          TEXT NOT NULL CHECK (kind IN ('message','note','system')),
  body          TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  meta_json     TEXT CHECK (meta_json IS NULL OR json_valid(meta_json)),
  created_by    TEXT NOT NULL CHECK (length(created_by) BETWEEN 3 AND 80),
  created_at    TEXT NOT NULL,
  -- 0168: الحذف tombstone — العمودين دول بس بيتغيروا بعد الكتابة
  deleted_at    TEXT,
  deleted_by    TEXT
);
INSERT INTO entity_messages (id,entity_type,entity_id,kind,body,meta_json,created_by,created_at,deleted_at,deleted_by)
  SELECT id,entity_type,entity_id,kind,body,meta_json,created_by,created_at,deleted_at,deleted_by FROM entity_messages_0201;
DROP TABLE entity_messages_0201;
CREATE INDEX idx_entity_messages_thread ON entity_messages(entity_type, entity_id, created_at, id);
CREATE INDEX idx_entity_messages_live ON entity_messages(entity_type, entity_id, created_at, id) WHERE deleted_at IS NULL;
CREATE TRIGGER entity_messages_no_update BEFORE UPDATE ON entity_messages
WHEN NEW.id IS NOT OLD.id
  OR NEW.entity_type IS NOT OLD.entity_type
  OR NEW.entity_id IS NOT OLD.entity_id
  OR NEW.kind IS NOT OLD.kind
  OR NEW.body IS NOT OLD.body
  OR NEW.meta_json IS NOT OLD.meta_json
  OR NEW.created_by IS NOT OLD.created_by
  OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'entity_messages is append-only'); END;
CREATE TRIGGER entity_messages_no_delete BEFORE DELETE ON entity_messages
BEGIN SELECT RAISE(ABORT, 'entity_messages is append-only'); END;

DROP INDEX IF EXISTS idx_entity_activities_open;
ALTER TABLE entity_activities RENAME TO entity_activities_0201;
CREATE TABLE entity_activities (
  id            TEXT PRIMARY KEY NOT NULL,
  entity_type   TEXT NOT NULL CHECK (entity_type IN (
    'invoice','invoice_draft','family','child','subscription','trial','teacher','payment','credit_note',
    'expense','payroll_payment','staff_member','user','settings','period_lock','reconciliation_item',
    'journal_entry','lesson','old_chat','payment_link','family_contact','task')),
  entity_id     TEXT NOT NULL CHECK (length(entity_id) BETWEEN 1 AND 64),
  activity_type TEXT NOT NULL CHECK (activity_type IN ('email','call','meeting','todo','document')),
  summary       TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 200),
  due_date      TEXT CHECK (due_date IS NULL OR (length(due_date) = 10 AND date(due_date, '+0 days') IS due_date)),
  assigned_to   TEXT CHECK (assigned_to IS NULL OR assigned_to GLOB 'user:?*'),
  state         TEXT NOT NULL CHECK (state IN ('open','done','cancelled')),
  done_at       TEXT,
  created_at    TEXT NOT NULL,
  created_by    TEXT NOT NULL CHECK (created_by GLOB 'user:?*'),
  updated_at    TEXT NOT NULL,
  updated_by    TEXT NOT NULL CHECK (updated_by GLOB 'user:?*')
);
INSERT INTO entity_activities (id,entity_type,entity_id,activity_type,summary,due_date,assigned_to,state,done_at,created_at,created_by,updated_at,updated_by)
  SELECT id,entity_type,entity_id,activity_type,summary,due_date,assigned_to,state,done_at,created_at,created_by,updated_at,updated_by FROM entity_activities_0201;
DROP TABLE entity_activities_0201;
CREATE INDEX idx_entity_activities_open ON entity_activities(entity_type, entity_id, state, due_date);
