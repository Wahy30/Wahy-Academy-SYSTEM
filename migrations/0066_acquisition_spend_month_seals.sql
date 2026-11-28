-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Analytical legacy Meta month attestation only; not an accounting period lock.
CREATE TABLE acquisition_spend_month_seals (
  id TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL CHECK(account IN ('usd','egp')),
  currency TEXT NOT NULL CHECK(currency=UPPER(account)),
  month TEXT NOT NULL CHECK(length(month)=7 AND month>='0100-01' AND month<'9999-12' AND date(month||'-01','+0 days') IS month||'-01'),
  revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  row_count INTEGER NOT NULL CHECK(typeof(row_count)='integer' AND row_count BETWEEN 0 AND 9007199254740991),
  spend_total_minor INTEGER NOT NULL CHECK(typeof(spend_total_minor)='integer' AND spend_total_minor BETWEEN 0 AND 9007199254740991),
  sealed_by_user_id TEXT NOT NULL REFERENCES users(id),
  sealed_at TEXT NOT NULL CHECK(length(sealed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',sealed_at) IS sealed_at),
  UNIQUE(account,month,revision)
);
CREATE TRIGGER acquisition_spend_seal_no_update BEFORE UPDATE ON acquisition_spend_month_seals
BEGIN SELECT RAISE(ABORT,'acquisition_spend_seal_immutable'); END;
CREATE TRIGGER acquisition_spend_seal_no_delete BEFORE DELETE ON acquisition_spend_month_seals
BEGIN SELECT RAISE(ABORT,'acquisition_spend_seal_immutable'); END;
-- Reject replacement, skipped revisions, stale totals and unauthorized actors at the actual write.
CREATE TRIGGER acquisition_spend_seal_insert_guard BEFORE INSERT ON acquisition_spend_month_seals
WHEN EXISTS(SELECT 1 FROM acquisition_spend_month_seals WHERE id=NEW.id)
 OR NEW.revision<>COALESCE((SELECT MAX(revision) FROM acquisition_spend_month_seals WHERE account=NEW.account AND month=NEW.month),0)+1
 OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.sealed_by_user_id AND active=1 AND deleted_at IS NULL AND role IN ('owner','admin'))
 OR NOT EXISTS(SELECT COUNT(*) FROM ad_spend_daily WHERE deleted_at IS NULL AND account=NEW.account AND date>=NEW.month||'-01' AND date<date(NEW.month||'-01','+1 month')
   HAVING COUNT(*)=NEW.row_count AND COALESCE(SUM(spend),0)=NEW.spend_total_minor AND COUNT(*)=COUNT(CASE WHEN currency=NEW.currency THEN 1 END))
BEGIN SELECT RAISE(ABORT,'acquisition_spend_seal_conflict'); END;
