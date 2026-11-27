-- Pilot 0101; families owns these tables. No reward values, payouts or financial mutations.
CREATE TABLE referral_asks (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
  referral_trigger_key TEXT CHECK(referral_trigger_key IS NULL OR referral_trigger_key IN ('good_progress','surah_completed','manual')),
  referral_trigger_ref_id TEXT REFERENCES progress_reports(id),
  referral_report_version INTEGER CHECK(referral_report_version IS NULL OR (typeof(referral_report_version)='integer' AND referral_report_version BETWEEN 1 AND 9007199254740991)),
  referral_outcome TEXT CHECK(referral_outcome IS NULL OR referral_outcome IN ('pending','referred','declined')),
  status TEXT NOT NULL CHECK(status IN ('suggested','asked','closed','cancelled')),
  asked_at TEXT, asked_by TEXT REFERENCES users(id), referral_delivery_kind TEXT CHECK(referral_delivery_kind IS NULL OR referral_delivery_kind='fake'),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK((asked_at IS NULL)=(asked_by IS NULL)), CHECK((asked_at IS NULL)=(referral_delivery_kind IS NULL)),
  CHECK(status<>'suggested' OR asked_at IS NULL), CHECK(status NOT IN ('asked','closed') OR asked_at IS NOT NULL),
  CHECK((referral_trigger_ref_id IS NULL)=(referral_report_version IS NULL)),
  CHECK(referral_trigger_key IS NULL OR (referral_trigger_key='manual')=(referral_trigger_ref_id IS NULL))
);
CREATE UNIQUE INDEX idx_referral_asks_open ON referral_asks(family_id) WHERE deleted_at IS NULL AND status IN ('suggested','asked');
CREATE UNIQUE INDEX idx_referral_asks_report ON referral_asks(referral_trigger_ref_id) WHERE referral_trigger_ref_id IS NOT NULL;
CREATE INDEX idx_referral_asks_family ON referral_asks(family_id,created_at,id);
CREATE TABLE referral_contact_preferences (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
  referral_consent_state TEXT CHECK(referral_consent_state IS NULL OR referral_consent_state IN ('unknown','granted','declined','withdrawn')),
  referral_consent_method TEXT CHECK(referral_consent_method IS NULL OR referral_consent_method IN ('whatsapp','call','form')),
  recorded_at TEXT NOT NULL, recorded_by TEXT REFERENCES users(id),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK(referral_consent_state IS NULL OR referral_consent_state='unknown' OR referral_consent_method IS NOT NULL)
);
CREATE UNIQUE INDEX idx_referral_preferences_current ON referral_contact_preferences(family_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_referral_preferences_family ON referral_contact_preferences(family_id);
CREATE TRIGGER referral_asks_insert_guard BEFORE INSERT ON referral_asks BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN NEW.referral_trigger_key IS NULL OR NEW.referral_outcome IS NULL THEN RAISE(ABORT,'referral_conflict') END;
END;
CREATE TRIGGER referral_asks_update_guard BEFORE UPDATE ON referral_asks BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.referral_trigger_key IS NOT NULL OR NEW.referral_trigger_ref_id IS NOT NULL OR NEW.referral_report_version IS NOT NULL OR NEW.referral_outcome IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
  SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) OR OLD.family_id NOT IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'family_closed') END;
END;
CREATE TRIGGER referral_contact_preferences_insert_guard BEFORE INSERT ON referral_contact_preferences BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL) THEN RAISE(ABORT,'family_closed') END;
  SELECT CASE WHEN NEW.referral_consent_state IS NULL THEN RAISE(ABORT,'referral_conflict') END;
END;
CREATE TRIGGER referral_contact_preferences_update_guard BEFORE UPDATE ON referral_contact_preferences BEGIN
  SELECT CASE WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL) AND (NEW.referral_consent_state IS NOT NULL OR NEW.referral_consent_method IS NOT NULL) THEN RAISE(ABORT,'family_anonymized') END;
  SELECT CASE WHEN NEW.family_id IS NOT OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL) OR OLD.family_id NOT IN (WITH RECURSIVE lineage(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)) THEN RAISE(ABORT,'family_closed') END;
END;
