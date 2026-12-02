-- Audit 25 High 1 (verified at tip): a family login email change must invalidate old portal links and sessions.
-- portal_auth_version bumps on every normalized-email change; logins/sessions carry the version they were issued under
-- and only match while it is current. The trigger forces every email-changing UPDATE to bump the version in the same
-- statement, so no code path can change the login identity and leave old credentials alive.
ALTER TABLE families ADD COLUMN portal_auth_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE portal_logins ADD COLUMN portal_auth_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE portal_sessions ADD COLUMN portal_auth_version INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER portal_email_identity_version BEFORE UPDATE ON families
WHEN lower(trim(COALESCE(NEW.email, ''))) IS NOT lower(trim(COALESCE(OLD.email, ''))) AND NEW.portal_auth_version IS OLD.portal_auth_version
BEGIN SELECT RAISE(ABORT, 'portal_email_identity_version: email change must bump portal_auth_version'); END;
