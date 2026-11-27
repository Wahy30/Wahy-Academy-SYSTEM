-- Assistant-owned local pilot. State is guarded, not append-only; no live lesson/task wiring.
CREATE TABLE family_absence_warnings(
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 absence_warning_subscription_key TEXT CHECK(absence_warning_subscription_key IS NULL OR (length(absence_warning_subscription_key) BETWEEN 6 AND 80 AND substr(absence_warning_subscription_key,1,5)='demo_' AND absence_warning_subscription_key NOT GLOB '*[^a-z0-9_]*')),
 absence_warning_status TEXT NOT NULL CHECK(absence_warning_status IN ('pending','reviewed','dismissed','cancelled','erased')),
 absence_warning_threshold INTEGER CHECK(absence_warning_threshold IS NULL OR (typeof(absence_warning_threshold)='integer' AND absence_warning_threshold BETWEEN 2 AND 10)),
 absence_warning_as_of TEXT CHECK(absence_warning_as_of IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_as_of) IS absence_warning_as_of),
 absence_warning_streak_end TEXT CHECK(absence_warning_streak_end IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_streak_end) IS absence_warning_streak_end),
 absence_warning_conflict_at TEXT CHECK(absence_warning_conflict_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_conflict_at) IS absence_warning_conflict_at),
 absence_warning_reviewed_at TEXT CHECK(absence_warning_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',absence_warning_reviewed_at) IS absence_warning_reviewed_at),
 absence_warning_reviewed_by TEXT REFERENCES users(id),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),created_by TEXT NOT NULL,
 updated_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at),deleted_at TEXT CHECK(deleted_at IS NULL),
 CHECK((absence_warning_reviewed_at IS NULL)=(absence_warning_reviewed_by IS NULL)),
 CHECK(absence_warning_reviewed_at IS NULL OR (absence_warning_reviewed_at>=created_at AND absence_warning_reviewed_at<=updated_at)),
 CHECK(absence_warning_conflict_at IS NULL OR (absence_warning_conflict_at>=created_at AND absence_warning_conflict_at<=updated_at AND (absence_warning_reviewed_at IS NULL OR absence_warning_conflict_at<=absence_warning_reviewed_at))),
 CHECK((absence_warning_status IN ('reviewed','dismissed') AND absence_warning_reviewed_at IS NOT NULL) OR (absence_warning_status IN ('pending','cancelled') AND absence_warning_reviewed_at IS NULL) OR absence_warning_status='erased'),
 CHECK((absence_warning_status='erased' AND absence_warning_subscription_key IS NULL AND absence_warning_threshold IS NULL AND absence_warning_as_of IS NULL AND absence_warning_streak_end IS NULL AND absence_warning_conflict_at IS NULL) OR (absence_warning_status<>'erased' AND absence_warning_subscription_key IS NOT NULL AND absence_warning_threshold IS NOT NULL AND absence_warning_as_of IS created_at AND absence_warning_streak_end IS NOT NULL AND absence_warning_streak_end<=created_at))
);
CREATE INDEX idx_absence_warning_family ON family_absence_warnings(family_id,created_at,id);
CREATE INDEX idx_absence_warning_subscription ON family_absence_warnings(absence_warning_subscription_key,created_at,id);
CREATE UNIQUE INDEX uq_absence_warning_pending ON family_absence_warnings(absence_warning_subscription_key) WHERE absence_warning_status='pending';
CREATE TRIGGER absence_warning_no_delete BEFORE DELETE ON family_absence_warnings BEGIN SELECT RAISE(ABORT,'absence warning immutable identity'); END;
CREATE TRIGGER absence_warning_insert_guard BEFORE INSERT ON family_absence_warnings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out=0) THEN RAISE(ABORT,'family_closed') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_absence_warnings WHERE id=NEW.id) THEN RAISE(ABORT,'absence warning immutable identity') END;
 SELECT CASE WHEN NEW.absence_warning_status<>'pending' OR NEW.absence_warning_conflict_at IS NOT NULL OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1 FROM users WHERE 'user:'||id=NEW.created_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'absence warning invalid creation') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_absence_warnings WHERE absence_warning_subscription_key=NEW.absence_warning_subscription_key AND (family_id<>NEW.family_id OR absence_warning_status IN ('pending','cancelled') OR absence_warning_reviewed_at IS NULL OR NEW.absence_warning_streak_end<=absence_warning_reviewed_at OR NEW.created_at<updated_at)) THEN RAISE(ABORT,'absence warning cycle conflict') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_absence_warnings WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage) AND family_id<>NEW.family_id) THEN RAISE(ABORT,'absence warning merge pending') END;
END;
CREATE TRIGGER absence_warning_update_guard BEFORE UPDATE ON family_absence_warnings BEGIN
 SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW.updated_at<OLD.updated_at THEN RAISE(ABORT,'absence warning immutable identity') END;
 SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL) AND OLD.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'absence warning invalid merge') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.absence_warning_status<>'erased' OR NEW.absence_warning_subscription_key IS NOT NULL OR NEW.absence_warning_threshold IS NOT NULL OR NEW.absence_warning_as_of IS NOT NULL OR NEW.absence_warning_streak_end IS NOT NULL OR NEW.absence_warning_conflict_at IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
 SELECT CASE WHEN NEW.absence_warning_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) THEN RAISE(ABORT,'absence warning invalid erasure') END;
 SELECT CASE WHEN NEW.absence_warning_status<>'erased' AND (NEW.absence_warning_subscription_key IS NOT OLD.absence_warning_subscription_key OR NEW.absence_warning_threshold IS NOT OLD.absence_warning_threshold OR NEW.absence_warning_as_of IS NOT OLD.absence_warning_as_of OR NEW.absence_warning_streak_end IS NOT OLD.absence_warning_streak_end) THEN RAISE(ABORT,'absence warning immutable evidence') END;
 SELECT CASE WHEN NEW.absence_warning_status<>'erased' AND NEW.absence_warning_conflict_at IS NOT OLD.absence_warning_conflict_at AND NOT (OLD.absence_warning_status='pending' AND NEW.absence_warning_status='pending' AND NEW.family_id=OLD.family_id AND OLD.absence_warning_conflict_at IS NULL AND NEW.absence_warning_conflict_at IS NEW.updated_at AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out=0)) THEN RAISE(ABORT,'absence warning conflict immutable') END;
 SELECT CASE WHEN NOT (
  (NEW.absence_warning_status=OLD.absence_warning_status AND NEW.absence_warning_reviewed_at IS OLD.absence_warning_reviewed_at AND NEW.absence_warning_reviewed_by IS OLD.absence_warning_reviewed_by) OR
  (NEW.absence_warning_status='erased' AND NEW.absence_warning_reviewed_at IS OLD.absence_warning_reviewed_at AND NEW.absence_warning_reviewed_by IS OLD.absence_warning_reviewed_by) OR
  (OLD.absence_warning_status='pending' AND NEW.absence_warning_status='cancelled' AND NEW.absence_warning_reviewed_at IS NULL) OR
  (OLD.absence_warning_status IN ('pending','cancelled') AND NEW.absence_warning_status IN ('reviewed','dismissed') AND NEW.family_id=OLD.family_id AND NEW.absence_warning_reviewed_at=NEW.updated_at AND EXISTS(SELECT 1 FROM users WHERE id=NEW.absence_warning_reviewed_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL AND contact_opt_out=0))
 ) THEN RAISE(ABORT,'absence warning invalid transition') END;
 SELECT CASE WHEN NEW.absence_warning_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) THEN RAISE(ABORT,'family_closed') END;
END;
