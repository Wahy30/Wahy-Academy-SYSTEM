-- Pilot 0103. Explicit family marketing consent, independent of testimonial/referral. No membership or payment copies.
CREATE TABLE audience_contact_preferences (
 id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
 audience_consent_state TEXT CHECK(audience_consent_state IS NULL OR audience_consent_state IN ('granted','withdrawn')),
 audience_consent_method TEXT CHECK(audience_consent_method IS NULL OR audience_consent_method IN ('whatsapp','form')),
 audience_consent_evidence_ref TEXT CHECK(audience_consent_evidence_ref IS NULL OR length(audience_consent_evidence_ref) BETWEEN 1 AND 128),
 audience_purpose_key TEXT NOT NULL CHECK(audience_purpose_key='marketing_audience'),
 audience_revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(audience_revision)='integer' AND audience_revision BETWEEN 1 AND 9007199254740991),
 audience_recorded_at TEXT NOT NULL, audience_recorded_by TEXT NOT NULL REFERENCES users(id),
 audience_withdrawn_at TEXT, audience_withdrawn_by TEXT REFERENCES users(id),
 created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
 CHECK((audience_withdrawn_at IS NULL)=(audience_withdrawn_by IS NULL)),
 CHECK(audience_consent_state IS NULL OR (audience_consent_state='withdrawn')=(audience_withdrawn_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_audience_active ON audience_contact_preferences(family_id) WHERE deleted_at IS NULL AND audience_consent_state='granted';
CREATE INDEX idx_audience_family ON audience_contact_preferences(family_id);
CREATE INDEX idx_audience_recorder ON audience_contact_preferences(audience_recorded_by);
CREATE INDEX idx_audience_withdrawer ON audience_contact_preferences(audience_withdrawn_by);
CREATE TRIGGER audience_consent_insert BEFORE INSERT ON audience_contact_preferences BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) THEN RAISE(ABORT,'family_closed') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM audience_contact_preferences WHERE id=NEW.id OR (family_id=NEW.family_id AND deleted_at IS NULL AND audience_consent_state='granted')) THEN RAISE(ABORT,'audience_conflict') END;
 SELECT CASE WHEN NEW.audience_consent_state IS NOT 'granted' OR NEW.audience_consent_method IS NULL OR NEW.audience_consent_evidence_ref IS NULL OR NEW.audience_revision<>1 OR NEW.deleted_at IS NOT NULL OR NEW.audience_withdrawn_at IS NOT NULL THEN RAISE(ABORT,'audience_conflict') END;
END;
CREATE TRIGGER audience_consent_update BEFORE UPDATE ON audience_contact_preferences BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.audience_consent_state IS NOT NULL OR NEW.audience_consent_method IS NOT NULL OR NEW.audience_consent_evidence_ref IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
 SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.audience_purpose_key IS NOT OLD.audience_purpose_key OR NEW.audience_recorded_at IS NOT OLD.audience_recorded_at OR NEW.audience_recorded_by IS NOT OLD.audience_recorded_by OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.audience_revision<>OLD.audience_revision+1 OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT OLD.deleted_at) OR (OLD.audience_withdrawn_at IS NOT NULL AND (NEW.audience_withdrawn_at IS NOT OLD.audience_withdrawn_at OR NEW.audience_withdrawn_by IS NOT OLD.audience_withdrawn_by)) THEN RAISE(ABORT,'audience_conflict') END;
 SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND (NEW.deleted_at IS NULL OR NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) OR OLD.family_id NOT IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'family_closed') END;
 SELECT CASE WHEN (NEW.audience_consent_state IS NOT OLD.audience_consent_state OR NEW.audience_consent_method IS NOT OLD.audience_consent_method OR NEW.audience_consent_evidence_ref IS NOT OLD.audience_consent_evidence_ref) AND NOT ((OLD.audience_consent_state='granted' AND NEW.audience_consent_state='withdrawn' AND NEW.audience_withdrawn_at IS NOT NULL AND NEW.audience_consent_method IS OLD.audience_consent_method AND NEW.audience_consent_evidence_ref IS OLD.audience_consent_evidence_ref) OR (NEW.audience_consent_state IS NULL AND NEW.audience_consent_method IS NULL AND NEW.audience_consent_evidence_ref IS NULL AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL))) THEN RAISE(ABORT,'audience_conflict') END;
END;
CREATE TRIGGER audience_consent_no_delete BEFORE DELETE ON audience_contact_preferences BEGIN SELECT RAISE(ABORT,'audience append-only'); END;
CREATE TABLE segments(
 id TEXT PRIMARY KEY, audience_segment_key TEXT NOT NULL CHECK(audience_segment_key IN ('global','own')),
 audience_filter_key TEXT NOT NULL, audience_filter_value TEXT NOT NULL,
 audience_revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(audience_revision)='integer' AND audience_revision BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
 CHECK((audience_filter_key='stage_is' AND audience_filter_value IN ('new_conversation','qualified','trial_booked','trial_attended','offer_sent','subscribed_unpaid','paid','active','lost','disqualified'))
 OR (audience_filter_key='source_is' AND audience_filter_value IN ('whatsapp_ad','instagram','messenger','organic_whatsapp','referral','website','old_chat','other'))
 OR (audience_filter_key IN ('trial_attended_not_subscribed','paused_since') AND audience_filter_value IN ('30','60','90'))
 OR (audience_filter_key IN ('active_subscription','formerly_subscribed') AND audience_filter_value='yes'))
);
CREATE INDEX idx_segments_creator ON segments(created_by);
