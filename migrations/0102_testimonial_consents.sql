-- Pilot 0102, families-owned, text-only consent. deleted_at is irreversible merge suspension.
CREATE TABLE testimonial_consents(
  id TEXT PRIMARY KEY,family_id TEXT NOT NULL REFERENCES families(id),child_id TEXT REFERENCES children(id),
  testimonial_scope_key TEXT CHECK(testimonial_scope_key IS NULL OR testimonial_scope_key IN ('ads','website','social')),
  testimonial_quote_text TEXT CHECK(testimonial_quote_text IS NULL OR length(testimonial_quote_text) BETWEEN 1 AND 4000),
  testimonial_evidence_ref TEXT CHECK(testimonial_evidence_ref IS NULL OR length(testimonial_evidence_ref) BETWEEN 1 AND 128),
  testimonial_method TEXT CHECK(testimonial_method IS NULL OR testimonial_method IN ('whatsapp','call','form')),
  consent_given_at TEXT NOT NULL,recorded_by TEXT NOT NULL REFERENCES users(id),withdrawn_at TEXT,withdrawn_by TEXT REFERENCES users(id),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL,created_by TEXT,updated_at TEXT NOT NULL,deleted_at TEXT,
  CHECK(child_id IS NULL),CHECK((withdrawn_at IS NULL)=(withdrawn_by IS NULL))
);
CREATE UNIQUE INDEX idx_testimonial_active ON testimonial_consents(family_id,testimonial_scope_key) WHERE withdrawn_at IS NULL AND deleted_at IS NULL AND testimonial_scope_key IS NOT NULL;
CREATE INDEX idx_testimonial_history ON testimonial_consents(family_id,testimonial_scope_key,created_at,id);
CREATE TRIGGER testimonial_insert_guard BEFORE INSERT ON testimonial_consents BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM testimonial_consents WHERE id=NEW.id OR (family_id=NEW.family_id AND testimonial_scope_key=NEW.testimonial_scope_key AND withdrawn_at IS NULL AND deleted_at IS NULL)) THEN RAISE(ABORT,'testimonial_conflict') END;
  SELECT CASE WHEN NEW.testimonial_scope_key IS NULL OR NEW.testimonial_quote_text IS NULL OR NEW.testimonial_evidence_ref IS NULL OR NEW.testimonial_method IS NULL OR NEW.withdrawn_at IS NOT NULL OR NEW.deleted_at IS NOT NULL OR NEW.revision<>1 THEN RAISE(ABORT,'testimonial_conflict') END;
END;
CREATE TRIGGER testimonial_update_guard BEFORE UPDATE ON testimonial_consents BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.testimonial_scope_key IS NOT NULL OR NEW.testimonial_quote_text IS NOT NULL OR NEW.testimonial_evidence_ref IS NOT NULL OR NEW.testimonial_method IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
  SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND (NEW.deleted_at IS NULL OR NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) OR OLD.family_id NOT IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.child_id IS NOT OLD.child_id OR NEW.recorded_by IS NOT OLD.recorded_by OR NEW.consent_given_at IS NOT OLD.consent_given_at OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.revision<>OLD.revision+1 OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT OLD.deleted_at) OR (OLD.withdrawn_at IS NOT NULL AND (NEW.withdrawn_at IS NOT OLD.withdrawn_at OR NEW.withdrawn_by IS NOT OLD.withdrawn_by)) THEN RAISE(ABORT,'testimonial_conflict') END;
  SELECT CASE WHEN (NEW.testimonial_scope_key IS NOT OLD.testimonial_scope_key OR NEW.testimonial_quote_text IS NOT OLD.testimonial_quote_text OR NEW.testimonial_evidence_ref IS NOT OLD.testimonial_evidence_ref OR NEW.testimonial_method IS NOT OLD.testimonial_method) AND NOT (NEW.testimonial_scope_key IS NULL AND NEW.testimonial_quote_text IS NULL AND NEW.testimonial_evidence_ref IS NULL AND NEW.testimonial_method IS NULL AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL)) THEN RAISE(ABORT,'testimonial_conflict') END;
END;
CREATE TRIGGER testimonial_no_delete BEFORE DELETE ON testimonial_consents BEGIN SELECT RAISE(ABORT,'testimonial append-only'); END;
