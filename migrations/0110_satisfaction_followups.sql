-- Assistant-owned synthetic pilot. Guarded state, not append-only; no contact or satisfaction score.
CREATE TABLE family_satisfaction_followups(
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 satisfaction_followup_subscription_key TEXT UNIQUE CHECK(satisfaction_followup_subscription_key IS NULL OR (length(satisfaction_followup_subscription_key) BETWEEN 6 AND 80 AND substr(satisfaction_followup_subscription_key,1,5)='demo_' AND satisfaction_followup_subscription_key NOT GLOB '*[^a-z0-9_]*')),
 satisfaction_followup_status TEXT NOT NULL CHECK(satisfaction_followup_status IN ('pending','reviewed','skipped','cancelled','erased')),
 satisfaction_followup_start_date TEXT CHECK(satisfaction_followup_start_date IS NULL OR date(satisfaction_followup_start_date) IS satisfaction_followup_start_date),
 satisfaction_followup_days INTEGER CHECK(satisfaction_followup_days IS NULL OR (typeof(satisfaction_followup_days)='integer' AND satisfaction_followup_days BETWEEN 7 AND 30)),
 satisfaction_followup_due_date TEXT CHECK(satisfaction_followup_due_date IS NULL OR date(satisfaction_followup_due_date) IS satisfaction_followup_due_date),
 satisfaction_followup_cairo_day TEXT CHECK(satisfaction_followup_cairo_day IS NULL OR date(satisfaction_followup_cairo_day) IS satisfaction_followup_cairo_day),
 satisfaction_followup_reviewed_at TEXT CHECK(satisfaction_followup_reviewed_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',satisfaction_followup_reviewed_at) IS satisfaction_followup_reviewed_at),
 satisfaction_followup_reviewed_by TEXT REFERENCES users(id),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),created_by TEXT NOT NULL,
 updated_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at AND updated_at>=created_at),deleted_at TEXT CHECK(deleted_at IS NULL),
 CHECK((satisfaction_followup_reviewed_at IS NULL)=(satisfaction_followup_reviewed_by IS NULL)),
 CHECK(satisfaction_followup_reviewed_at IS NULL OR (satisfaction_followup_reviewed_at>=created_at AND satisfaction_followup_reviewed_at<=updated_at)),
 CHECK((satisfaction_followup_status IN ('reviewed','skipped') AND satisfaction_followup_reviewed_at IS NOT NULL) OR (satisfaction_followup_status IN ('pending','cancelled') AND satisfaction_followup_reviewed_at IS NULL) OR satisfaction_followup_status='erased'),
 CHECK((satisfaction_followup_status='erased' AND satisfaction_followup_subscription_key IS NULL AND satisfaction_followup_start_date IS NULL AND satisfaction_followup_days IS NULL AND satisfaction_followup_due_date IS NULL AND satisfaction_followup_cairo_day IS NULL) OR (satisfaction_followup_status<>'erased' AND satisfaction_followup_subscription_key IS NOT NULL AND satisfaction_followup_start_date IS NOT NULL AND satisfaction_followup_days IS NOT NULL AND satisfaction_followup_due_date IS NOT NULL AND satisfaction_followup_cairo_day IS NOT NULL AND date(satisfaction_followup_start_date,'+'||satisfaction_followup_days||' days') IS satisfaction_followup_due_date AND satisfaction_followup_cairo_day>=satisfaction_followup_due_date))
);
CREATE INDEX idx_satisfaction_followup_family ON family_satisfaction_followups(family_id,id);
CREATE TRIGGER satisfaction_followup_no_delete BEFORE DELETE ON family_satisfaction_followups BEGIN SELECT RAISE(ABORT,'satisfaction followup immutable identity'); END;
CREATE TRIGGER satisfaction_followup_insert_guard BEFORE INSERT ON family_satisfaction_followups BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out=0) THEN RAISE(ABORT,'family_closed') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_satisfaction_followups WHERE id=NEW.id OR satisfaction_followup_subscription_key=NEW.satisfaction_followup_subscription_key) THEN RAISE(ABORT,'satisfaction followup immutable identity') END;
 SELECT CASE WHEN NEW.satisfaction_followup_status<>'pending' OR NEW.updated_at<>NEW.created_at OR NOT EXISTS(SELECT 1 FROM users WHERE 'user:'||id=NEW.created_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'satisfaction followup invalid creation') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM family_satisfaction_followups WHERE family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage) AND family_id<>NEW.family_id) THEN RAISE(ABORT,'satisfaction followup merge pending') END;
END;
CREATE TRIGGER satisfaction_followup_update_guard BEFORE UPDATE ON family_satisfaction_followups BEGIN
 SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR NEW.updated_at<OLD.updated_at THEN RAISE(ABORT,'satisfaction followup immutable identity') END;
 SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND NOT (EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL) AND OLD.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'satisfaction followup invalid merge') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.satisfaction_followup_status<>'erased' OR NEW.satisfaction_followup_subscription_key IS NOT NULL OR NEW.satisfaction_followup_start_date IS NOT NULL OR NEW.satisfaction_followup_days IS NOT NULL OR NEW.satisfaction_followup_due_date IS NOT NULL OR NEW.satisfaction_followup_cairo_day IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
 SELECT CASE WHEN NEW.satisfaction_followup_status='erased' AND NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) THEN RAISE(ABORT,'satisfaction followup invalid erasure') END;
 SELECT CASE WHEN NEW.satisfaction_followup_status<>'erased' AND (NEW.satisfaction_followup_subscription_key IS NOT OLD.satisfaction_followup_subscription_key OR NEW.satisfaction_followup_start_date IS NOT OLD.satisfaction_followup_start_date OR NEW.satisfaction_followup_days IS NOT OLD.satisfaction_followup_days OR NEW.satisfaction_followup_due_date IS NOT OLD.satisfaction_followup_due_date OR NEW.satisfaction_followup_cairo_day IS NOT OLD.satisfaction_followup_cairo_day) THEN RAISE(ABORT,'satisfaction followup immutable evidence') END;
 SELECT CASE WHEN NOT (
  (NEW.satisfaction_followup_status=OLD.satisfaction_followup_status AND NEW.satisfaction_followup_reviewed_at IS OLD.satisfaction_followup_reviewed_at AND NEW.satisfaction_followup_reviewed_by IS OLD.satisfaction_followup_reviewed_by) OR
  (NEW.satisfaction_followup_status='erased' AND NEW.satisfaction_followup_reviewed_at IS OLD.satisfaction_followup_reviewed_at AND NEW.satisfaction_followup_reviewed_by IS OLD.satisfaction_followup_reviewed_by) OR
  (OLD.satisfaction_followup_status='pending' AND NEW.satisfaction_followup_status='cancelled' AND NEW.satisfaction_followup_reviewed_at IS NULL) OR
  (OLD.satisfaction_followup_status='pending' AND NEW.satisfaction_followup_status IN ('reviewed','skipped') AND NEW.family_id=OLD.family_id AND NEW.satisfaction_followup_reviewed_at=NEW.updated_at AND EXISTS(SELECT 1 FROM users WHERE id=NEW.satisfaction_followup_reviewed_by AND role IN ('owner','admin') AND active=1 AND deleted_at IS NULL) AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL AND contact_opt_out=0))
 ) THEN RAISE(ABORT,'satisfaction followup invalid transition') END;
 SELECT CASE WHEN NEW.satisfaction_followup_status='pending' AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND contact_opt_out=1) THEN RAISE(ABORT,'family_closed') END;
END;
