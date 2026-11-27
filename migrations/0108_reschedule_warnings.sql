-- Assistant-owned local pilot. Claude Code owns future lesson-event/task integration.
CREATE TABLE family_reschedule_warnings(
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 reschedule_warning_status TEXT NOT NULL CHECK(reschedule_warning_status IN ('pending','reviewed','dismissed','cancelled','superseded','erased')),
 reschedule_warning_threshold INTEGER CHECK(reschedule_warning_threshold IS NULL OR (typeof(reschedule_warning_threshold)='integer' AND reschedule_warning_threshold BETWEEN 1 AND 20)),
 reschedule_warning_window_days INTEGER CHECK(reschedule_warning_window_days IS NULL OR (typeof(reschedule_warning_window_days)='integer' AND reschedule_warning_window_days BETWEEN 1 AND 90)),
 reschedule_warning_as_of TEXT CHECK(reschedule_warning_as_of IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_as_of) IS reschedule_warning_as_of),
 reschedule_warning_reviewed_by TEXT REFERENCES users(id), reschedule_warning_reviewed_at TEXT CHECK(reschedule_warning_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_reviewed_at) IS reschedule_warning_reviewed_at),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL,
 updated_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at), deleted_at TEXT CHECK(deleted_at IS NULL),
 CHECK((reschedule_warning_reviewed_at IS NULL)=(reschedule_warning_reviewed_by IS NULL)),
 CHECK(reschedule_warning_reviewed_at IS NULL OR (reschedule_warning_reviewed_at>=created_at AND reschedule_warning_reviewed_at<=updated_at)),
 CHECK((reschedule_warning_status IN ('reviewed','dismissed') AND reschedule_warning_reviewed_at IS NOT NULL) OR (reschedule_warning_status IN ('pending','cancelled','superseded') AND reschedule_warning_reviewed_at IS NULL) OR reschedule_warning_status='erased'),
 CHECK((reschedule_warning_status='erased' AND reschedule_warning_threshold IS NULL AND reschedule_warning_window_days IS NULL AND reschedule_warning_as_of IS NULL) OR (reschedule_warning_status<>'erased' AND reschedule_warning_threshold IS NOT NULL AND reschedule_warning_window_days IS NOT NULL AND reschedule_warning_as_of IS NOT NULL AND reschedule_warning_as_of=created_at))
);
CREATE INDEX idx_reschedule_warning_family ON family_reschedule_warnings(family_id,created_at,id);
CREATE UNIQUE INDEX uq_reschedule_warning_pending ON family_reschedule_warnings(family_id) WHERE reschedule_warning_status='pending';
CREATE TRIGGER reschedule_warning_no_delete BEFORE DELETE ON family_reschedule_warnings BEGIN SELECT RAISE(ABORT,'warning append-only identity'); END;
CREATE TRIGGER reschedule_warning_insert_guard BEFORE INSERT ON family_reschedule_warnings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out=0) THEN RAISE(ABORT,'family_closed') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_reschedule_warnings WHERE id=NEW.id) THEN RAISE(ABORT,'warning append-only identity') END;
 SELECT CASE WHEN NEW.reschedule_warning_status<>'pending' OR NEW.reschedule_warning_reviewed_at IS NOT NULL OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1 FROM users WHERE 'user:'||id=NEW.created_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'warning invalid creation') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_reschedule_warnings WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage) AND (reschedule_warning_status IN ('pending','cancelled','erased') OR family_id<>NEW.family_id OR created_at>NEW.created_at OR (reschedule_warning_reviewed_at IS NOT NULL AND (strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_reviewed_at,'+'||NEW.reschedule_warning_window_days||' days') IS NULL OR NEW.created_at<strftime('%Y-%m-%dT%H:%M:%fZ',reschedule_warning_reviewed_at,'+'||NEW.reschedule_warning_window_days||' days'))))) THEN RAISE(ABORT,'warning cycle conflict') END;
END;
CREATE TRIGGER reschedule_warning_update_guard BEFORE UPDATE ON family_reschedule_warnings BEGIN
 SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW.updated_at<OLD.updated_at THEN RAISE(ABORT,'warning immutable identity') END;
 SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL) AND OLD.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'warning invalid merge') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.reschedule_warning_status<>'erased' OR NEW.reschedule_warning_threshold IS NOT NULL OR NEW.reschedule_warning_window_days IS NOT NULL OR NEW.reschedule_warning_as_of IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
 SELECT CASE WHEN NEW.reschedule_warning_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) THEN RAISE(ABORT,'warning invalid erasure') END;
 SELECT CASE WHEN NEW.reschedule_warning_status<>'erased' AND (NEW.reschedule_warning_threshold IS NOT OLD.reschedule_warning_threshold OR NEW.reschedule_warning_window_days IS NOT OLD.reschedule_warning_window_days OR NEW.reschedule_warning_as_of IS NOT OLD.reschedule_warning_as_of) THEN RAISE(ABORT,'warning immutable evidence') END;
 SELECT CASE WHEN NOT (
  (NEW.reschedule_warning_status=OLD.reschedule_warning_status AND NEW.reschedule_warning_reviewed_at IS OLD.reschedule_warning_reviewed_at AND NEW.reschedule_warning_reviewed_by IS OLD.reschedule_warning_reviewed_by) OR
  (NEW.reschedule_warning_status='erased' AND NEW.reschedule_warning_reviewed_at IS OLD.reschedule_warning_reviewed_at AND NEW.reschedule_warning_reviewed_by IS OLD.reschedule_warning_reviewed_by) OR
  (OLD.reschedule_warning_status='pending' AND NEW.reschedule_warning_status IN ('cancelled','superseded') AND NEW.reschedule_warning_reviewed_at IS NULL) OR
  (OLD.reschedule_warning_status IN ('pending','cancelled') AND NEW.reschedule_warning_status IN ('reviewed','dismissed') AND NEW.family_id=OLD.family_id AND NEW.reschedule_warning_reviewed_at=NEW.updated_at AND EXISTS(SELECT 1 FROM users WHERE id=NEW.reschedule_warning_reviewed_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL AND contact_opt_out=0))
 ) THEN RAISE(ABORT,'warning invalid transition') END;
 SELECT CASE WHEN NEW.reschedule_warning_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) THEN RAISE(ABORT,'family_closed') END;
END;
