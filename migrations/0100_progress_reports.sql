-- Pilot 0100: subscriptions owns monthly progress reports. Claude Code renumbers at integration.
-- Content snapshots are append-only except canonical family relocation and irreversible privacy erasure.
-- Versions are inserted first, then the unique current pointer in the same Tx; no circular FK.
CREATE TABLE progress_report_versions (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL, subscription_id TEXT NOT NULL REFERENCES subscriptions(id), family_id TEXT NOT NULL REFERENCES families(id),
  month TEXT NOT NULL CHECK(length(month)=7 AND date(month||'-01') IS (month||'-01')),
  version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
  memorized_from TEXT CHECK(memorized_from IS NULL OR length(memorized_from) BETWEEN 1 AND 32),
  memorized_to TEXT CHECK(memorized_to IS NULL OR length(memorized_to) BETWEEN 1 AND 32),
  report_level_key TEXT CHECK(report_level_key IS NULL OR report_level_key IN ('beginner','intermediate','advanced')),
  rating INTEGER CHECK(rating IS NULL OR (typeof(rating)='integer' AND rating BETWEEN 1 AND 5)),
  surah_completed INTEGER CHECK(surah_completed IS NULL OR (typeof(surah_completed)='integer' AND surah_completed IN (0,1))),
  teacher_notes TEXT CHECK(teacher_notes IS NULL OR length(teacher_notes) BETWEEN 1 AND 500),
  correction_reason_key TEXT CHECK(correction_reason_key IS NULL OR correction_reason_key IN ('accuracy','missing_information','other')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT CHECK(deleted_at IS NULL),
  UNIQUE(report_id,version), UNIQUE(subscription_id,month,version)
);
CREATE INDEX idx_progress_versions_family ON progress_report_versions(family_id);
CREATE TABLE progress_reports (
  id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL REFERENCES subscriptions(id), family_id TEXT NOT NULL REFERENCES families(id),
  child_id TEXT NOT NULL REFERENCES children(id), teacher_id TEXT NOT NULL REFERENCES teachers(id),
  month TEXT NOT NULL CHECK(length(month)=7 AND date(month||'-01') IS (month||'-01')),
  current_version INTEGER NOT NULL CHECK(typeof(current_version)='integer' AND current_version BETWEEN 1 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  status TEXT NOT NULL CHECK(status IN ('draft','submitted','reviewed','sent')),
  submitted_at TEXT, reviewed_at TEXT, reviewed_by TEXT REFERENCES users(id), sent_to_parent_at TEXT, sent_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT CHECK(deleted_at IS NULL),
  UNIQUE(subscription_id,month), FOREIGN KEY(id,current_version) REFERENCES progress_report_versions(report_id,version),
  CHECK((status='draft')=(submitted_at IS NULL)),
  CHECK((status IN ('draft','submitted'))=(reviewed_at IS NULL)), CHECK((reviewed_at IS NULL)=(reviewed_by IS NULL)),
  CHECK((status<>'sent')=(sent_to_parent_at IS NULL)), CHECK((sent_to_parent_at IS NULL)=(sent_by IS NULL))
);
CREATE INDEX idx_progress_reports_family ON progress_reports(family_id);
CREATE INDEX idx_progress_reports_child ON progress_reports(child_id);
CREATE INDEX idx_progress_reports_teacher ON progress_reports(teacher_id);
CREATE INDEX idx_progress_reports_month_status ON progress_reports(month,status,id);
CREATE INDEX idx_progress_reports_reviewer ON progress_reports(reviewed_by);
CREATE INDEX idx_progress_reports_sender ON progress_reports(sent_by);
CREATE TRIGGER progress_report_versions_insert_guard BEFORE INSERT ON progress_report_versions BEGIN
  SELECT CASE WHEN NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL)) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM progress_report_versions WHERE id=NEW.id OR (report_id=NEW.report_id AND version=NEW.version) OR (subscription_id=NEW.subscription_id AND month=NEW.month AND version=NEW.version)) THEN RAISE(ABORT,'progress report versions append-only') END;
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=NEW.subscription_id AND family_id=NEW.family_id AND deleted_at IS NULL) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NEW.version=1 AND (NEW.correction_reason_key IS NOT NULL OR EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.report_id OR (subscription_id=NEW.subscription_id AND month=NEW.month))) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NEW.version>1 AND NOT EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.report_id AND subscription_id=NEW.subscription_id AND family_id=NEW.family_id AND month=NEW.month AND current_version=NEW.version-1 AND ((status='draft' AND NEW.correction_reason_key IS NULL) OR (status='sent' AND NEW.correction_reason_key IS NOT NULL))) THEN RAISE(ABORT,'progress_report_conflict') END;
END;
CREATE TRIGGER progress_report_versions_no_delete BEFORE DELETE ON progress_report_versions BEGIN SELECT RAISE(ABORT,'progress report versions append-only'); END;
CREATE TRIGGER progress_report_versions_update_guard BEFORE UPDATE ON progress_report_versions BEGIN
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.report_id IS NOT OLD.report_id OR NEW.subscription_id IS NOT OLD.subscription_id OR NEW.month IS NOT OLD.month OR NEW.version IS NOT OLD.version OR NEW.correction_reason_key IS NOT OLD.correction_reason_key OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at THEN RAISE(ABORT,'progress report versions append-only') END;
  SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) AND OLD.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'progress report versions append-only') END;
  SELECT CASE WHEN NOT (NEW.memorized_from IS OLD.memorized_from AND NEW.memorized_to IS OLD.memorized_to AND NEW.report_level_key IS OLD.report_level_key AND NEW.rating IS OLD.rating AND NEW.surah_completed IS OLD.surah_completed AND NEW.teacher_notes IS OLD.teacher_notes) AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND NEW.memorized_from IS NULL AND NEW.memorized_to IS NULL AND NEW.report_level_key IS NULL AND NEW.rating IS NULL AND NEW.surah_completed IS NULL AND NEW.teacher_notes IS NULL) THEN RAISE(ABORT,'progress report versions append-only') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND NOT (NEW.memorized_from IS NULL AND NEW.memorized_to IS NULL AND NEW.report_level_key IS NULL AND NEW.rating IS NULL AND NEW.surah_completed IS NULL AND NEW.teacher_notes IS NULL) THEN RAISE(ABORT,'family_anonymized') END;
  SELECT CASE WHEN NEW.family_id IS OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND NEW.memorized_from IS NULL AND NEW.memorized_to IS NULL AND NEW.report_level_key IS NULL AND NEW.rating IS NULL AND NEW.surah_completed IS NULL AND NEW.teacher_notes IS NULL) AND NEW.updated_at IS NOT OLD.updated_at THEN RAISE(ABORT,'progress report versions append-only') END;
END;
CREATE TRIGGER progress_reports_insert_guard BEFORE INSERT ON progress_reports BEGIN
  SELECT CASE WHEN NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL)) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM progress_reports WHERE id=NEW.id OR (subscription_id=NEW.subscription_id AND month=NEW.month)) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NEW.status<>'draft' OR NEW.revision<>1 OR NEW.current_version<>1 OR NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=NEW.subscription_id AND family_id=NEW.family_id AND child_id=NEW.child_id AND teacher_id=NEW.teacher_id AND deleted_at IS NULL) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM progress_report_versions WHERE report_id=NEW.id AND version=NEW.current_version AND subscription_id=NEW.subscription_id AND family_id=NEW.family_id AND month=NEW.month) THEN RAISE(ABORT,'progress_report_conflict') END;
END;
CREATE TRIGGER progress_reports_no_delete BEFORE DELETE ON progress_reports BEGIN SELECT RAISE(ABORT,'progress report history append-only'); END;
CREATE TRIGGER progress_reports_update_guard BEFORE UPDATE ON progress_reports BEGIN
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.subscription_id IS NOT OLD.subscription_id OR NEW.child_id IS NOT OLD.child_id OR NEW.teacher_id IS NOT OLD.teacher_id OR NEW.month IS NOT OLD.month OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW.revision<>OLD.revision+1 THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND NOT ((EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) AND OLD.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) AND NEW.current_version IS OLD.current_version AND NEW.status IS OLD.status AND NEW.submitted_at IS OLD.submitted_at AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.reviewed_by IS OLD.reviewed_by AND NEW.sent_to_parent_at IS OLD.sent_to_parent_at AND NEW.sent_by IS OLD.sent_by) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NEW.family_id IS OLD.family_id AND NOT (EXISTS (SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL)) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN NEW.family_id IS OLD.family_id AND NOT (
    (NEW.current_version=OLD.current_version+1 AND OLD.status IN ('draft','sent') AND NEW.status='draft') OR
    (NEW.current_version=OLD.current_version AND OLD.status='draft' AND NEW.status='submitted') OR
    (NEW.current_version=OLD.current_version AND OLD.status='submitted' AND NEW.status='reviewed' AND NEW.submitted_at IS OLD.submitted_at) OR
    (NEW.current_version=OLD.current_version AND OLD.status='reviewed' AND NEW.status='sent' AND NEW.submitted_at IS OLD.submitted_at AND NEW.reviewed_at IS OLD.reviewed_at AND NEW.reviewed_by IS OLD.reviewed_by)
  ) THEN RAISE(ABORT,'progress_report_conflict') END;
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM progress_report_versions WHERE report_id=NEW.id AND version=NEW.current_version AND subscription_id=NEW.subscription_id AND family_id=NEW.family_id AND month=NEW.month) THEN RAISE(ABORT,'progress_report_conflict') END;
END;
