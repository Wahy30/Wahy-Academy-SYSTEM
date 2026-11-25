-- Task 8b-1. Staging contains typed references and bounded booking data only.
CREATE TABLE import_subscription_rows (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id),
  row_number INTEGER NOT NULL CHECK (typeof(row_number)='integer' AND row_number BETWEEN 1 AND 100000),
  job_id TEXT REFERENCES jobs(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','erased')),
  reason_key TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  family_id TEXT NOT NULL REFERENCES families(id),
  child_id TEXT NOT NULL REFERENCES children(id),
  teacher_id TEXT NOT NULL REFERENCES teachers(id),
  package_id TEXT NOT NULL REFERENCES packages(id),
  subscription_id TEXT REFERENCES subscriptions(id),
  agreed_amount INTEGER CHECK (agreed_amount IS NULL OR (typeof(agreed_amount)='integer' AND agreed_amount BETWEEN 0 AND 9007199254740991)),
  currency TEXT CHECK (currency IS NULL OR currency IN ('USD','EGP')),
  start_date TEXT CHECK (start_date IS NULL OR date(start_date) IS start_date),
  schedule_tz TEXT,
  schedules_json TEXT CHECK (schedules_json IS NULL OR (length(schedules_json)<=1024 AND json_valid(schedules_json) AND json_type(schedules_json)='array' AND json_array_length(schedules_json) BETWEEN 1 AND 7)),
  UNIQUE(import_id,row_number),
  CHECK ((status='pending' AND agreed_amount IS NOT NULL AND currency IS NOT NULL AND start_date IS NOT NULL AND schedule_tz IS NOT NULL AND schedules_json IS NOT NULL AND subscription_id IS NULL)
    OR (status<>'pending' AND agreed_amount IS NULL AND currency IS NULL AND start_date IS NULL AND schedule_tz IS NULL AND schedules_json IS NULL)),
  CHECK (status<>'succeeded' OR subscription_id IS NOT NULL)
);
CREATE INDEX idx_import_subscription_rows_job_id ON import_subscription_rows(job_id);
CREATE INDEX idx_import_subscription_rows_family_id ON import_subscription_rows(family_id);
CREATE INDEX idx_import_subscription_rows_child_id ON import_subscription_rows(child_id);
CREATE INDEX idx_import_subscription_rows_teacher_id ON import_subscription_rows(teacher_id);
CREATE INDEX idx_import_subscription_rows_package_id ON import_subscription_rows(package_id);
CREATE INDEX idx_import_subscription_rows_subscription_id ON import_subscription_rows(subscription_id);
CREATE INDEX idx_import_subscription_rows_pending ON import_subscription_rows(status,created_at);
CREATE TRIGGER import_subscription_rows_closed_insert BEFORE INSERT ON import_subscription_rows
WHEN NOT EXISTS (SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_subscription_rows_closed_update BEFORE UPDATE ON import_subscription_rows
WHEN NEW.status='pending' AND NOT EXISTS (SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER import_subscription_rows_terminal_guard BEFORE UPDATE ON import_subscription_rows
WHEN OLD.status<>'pending' AND NEW.status<>OLD.status
BEGIN SELECT RAISE(ABORT,'import_terminal'); END;

-- Rejections before staging: explicitly client-reported, never a successful outcome.
CREATE TABLE import_rejections (
  id TEXT PRIMARY KEY, import_id TEXT NOT NULL REFERENCES imports(id),
  kind TEXT NOT NULL CHECK (kind IN ('teachers','families','children','subscriptions')),
  row_number INTEGER NOT NULL CHECK (typeof(row_number)='integer' AND row_number BETWEEN 1 AND 100000),
  reason_key TEXT NOT NULL CHECK (reason_key IN ('client_invalid','server_rejected','dependency_failed')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(import_id,kind,row_number)
);
-- Persist the declared sheet counts on sealing. Existing 8a open sessions remain compatible.
ALTER TABLE imports ADD COLUMN declared_teachers INTEGER CHECK (declared_teachers IS NULL OR (typeof(declared_teachers)='integer' AND declared_teachers BETWEEN 0 AND 100000));
ALTER TABLE imports ADD COLUMN declared_families INTEGER CHECK (declared_families IS NULL OR (typeof(declared_families)='integer' AND declared_families BETWEEN 0 AND 100000));
ALTER TABLE imports ADD COLUMN declared_children INTEGER CHECK (declared_children IS NULL OR (typeof(declared_children)='integer' AND declared_children BETWEEN 0 AND 100000));
ALTER TABLE imports ADD COLUMN declared_subscriptions INTEGER CHECK (declared_subscriptions IS NULL OR (typeof(declared_subscriptions)='integer' AND declared_subscriptions BETWEEN 0 AND 100000));
