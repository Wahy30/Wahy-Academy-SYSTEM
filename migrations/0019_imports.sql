-- Task 8a: typed staging only. No workbook blobs, legacy strings or new business-table columns.
CREATE TABLE import_teacher_rows (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id),
  row_number INTEGER NOT NULL CHECK (typeof(row_number) = 'integer' AND row_number > 0),
  job_id TEXT REFERENCES jobs(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','erased')),
  reason_key TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  teacher_id TEXT REFERENCES teachers(id), user_id TEXT REFERENCES users(id), name TEXT, gender TEXT, subjects TEXT, languages TEXT, max_weekly_minutes INTEGER, active INTEGER,
  UNIQUE (import_id,row_number),
  CHECK (status = 'pending' OR (name IS NULL))
);
CREATE INDEX idx_import_teacher_rows_job ON import_teacher_rows(job_id);
CREATE INDEX idx_import_teacher_rows_pending ON import_teacher_rows(status,created_at);
CREATE INDEX idx_import_teacher_rows_teacher_id ON import_teacher_rows(teacher_id);
CREATE INDEX idx_import_teacher_rows_user_id ON import_teacher_rows(user_id);
CREATE TABLE import_family_rows (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id),
  row_number INTEGER NOT NULL CHECK (typeof(row_number) = 'integer' AND row_number > 0),
  job_id TEXT REFERENCES jobs(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','erased')),
  reason_key TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  family_id TEXT REFERENCES families(id), assignee_id TEXT REFERENCES users(id), source_key TEXT, next_step_at TEXT, timezone TEXT, parent_name TEXT, email TEXT, next_step TEXT, phone_e164 TEXT, phone2_e164 TEXT, phone3_e164 TEXT, phone4_e164 TEXT, phone5_e164 TEXT,
  UNIQUE (import_id,row_number),
  CHECK (status = 'pending' OR (parent_name IS NULL AND email IS NULL AND next_step IS NULL AND phone_e164 IS NULL AND phone2_e164 IS NULL AND phone3_e164 IS NULL AND phone4_e164 IS NULL AND phone5_e164 IS NULL))
);
CREATE INDEX idx_import_family_rows_job ON import_family_rows(job_id);
CREATE INDEX idx_import_family_rows_pending ON import_family_rows(status,created_at);
CREATE INDEX idx_import_family_rows_family_id ON import_family_rows(family_id);
CREATE INDEX idx_import_family_rows_assignee_id ON import_family_rows(assignee_id);
CREATE INDEX idx_import_family_rows_phone_e164 ON import_family_rows(phone_e164);
CREATE INDEX idx_import_family_rows_phone2_e164 ON import_family_rows(phone2_e164);
CREATE INDEX idx_import_family_rows_phone3_e164 ON import_family_rows(phone3_e164);
CREATE INDEX idx_import_family_rows_phone4_e164 ON import_family_rows(phone4_e164);
CREATE INDEX idx_import_family_rows_phone5_e164 ON import_family_rows(phone5_e164);
CREATE TABLE import_child_rows (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id),
  row_number INTEGER NOT NULL CHECK (typeof(row_number) = 'integer' AND row_number > 0),
  job_id TEXT REFERENCES jobs(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','erased')),
  reason_key TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  family_id TEXT NOT NULL REFERENCES families(id), child_id TEXT REFERENCES children(id), family_row_number INTEGER, name TEXT, birth_year INTEGER, level_key TEXT, goal_key TEXT, teacher_gender_pref TEXT,
  UNIQUE (import_id,row_number),
  CHECK (status = 'pending' OR (name IS NULL))
);
CREATE INDEX idx_import_child_rows_job ON import_child_rows(job_id);
CREATE INDEX idx_import_child_rows_pending ON import_child_rows(status,created_at);
CREATE INDEX idx_import_child_rows_family_id ON import_child_rows(family_id);
CREATE INDEX idx_import_child_rows_child_id ON import_child_rows(child_id);
CREATE TRIGGER import_family_rows_closed_insert BEFORE INSERT ON import_family_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_family_rows_anon_insert BEFORE INSERT ON import_family_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER import_family_rows_anon_update BEFORE UPDATE ON import_family_rows
WHEN (NEW.parent_name IS NOT NULL OR NEW.email IS NOT NULL OR NEW.next_step IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.phone2_e164 IS NOT NULL OR NEW.phone3_e164 IS NOT NULL OR NEW.phone4_e164 IS NOT NULL OR NEW.phone5_e164 IS NOT NULL)
 AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id,NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER import_family_rows_closed_update BEFORE UPDATE ON import_family_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL AND anonymized_at IS NULL)
 AND (NEW.family_id IS NOT OLD.family_id OR NEW.parent_name IS NOT NULL OR NEW.email IS NOT NULL OR NEW.next_step IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.phone2_e164 IS NOT NULL OR NEW.phone3_e164 IS NOT NULL OR NEW.phone4_e164 IS NOT NULL OR NEW.phone5_e164 IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_family_rows_terminal_guard BEFORE UPDATE ON import_family_rows
WHEN OLD.status <> 'pending' AND (NEW.status = 'pending' OR NEW.parent_name IS NOT NULL OR NEW.email IS NOT NULL OR NEW.next_step IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.phone2_e164 IS NOT NULL OR NEW.phone3_e164 IS NOT NULL OR NEW.phone4_e164 IS NOT NULL OR NEW.phone5_e164 IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER import_child_rows_closed_insert BEFORE INSERT ON import_child_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_child_rows_anon_insert BEFORE INSERT ON import_child_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER import_child_rows_anon_update BEFORE UPDATE ON import_child_rows
WHEN (NEW.name IS NOT NULL)
 AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id,NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER import_child_rows_closed_update BEFORE UPDATE ON import_child_rows
WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL AND anonymized_at IS NULL)
 AND (NEW.family_id IS NOT OLD.family_id OR NEW.name IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_child_rows_terminal_guard BEFORE UPDATE ON import_child_rows
WHEN OLD.status <> 'pending' AND (NEW.status = 'pending' OR NEW.name IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
