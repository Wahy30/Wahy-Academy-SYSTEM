-- Audit fields (who and when) for tables added in 0115, 0117, 0118 and 0122, per the standing audit-fields rule.
-- Additive only. Existing rows get created_by 'system' (written by jobs or before the rule); updated_* stay NULL until the next change.
ALTER TABLE opt_out_suppression ADD COLUMN updated_at TEXT;
ALTER TABLE opt_out_suppression ADD COLUMN updated_by TEXT;
ALTER TABLE meta_audience_members ADD COLUMN created_by TEXT NOT NULL DEFAULT 'system';
ALTER TABLE meta_audience_members ADD COLUMN updated_by TEXT;
ALTER TABLE meta_pending_removals ADD COLUMN created_by TEXT NOT NULL DEFAULT 'system';
ALTER TABLE meta_pending_removals ADD COLUMN updated_at TEXT;
ALTER TABLE meta_pending_removals ADD COLUMN updated_by TEXT;
ALTER TABLE password_reset_codes ADD COLUMN created_by TEXT NOT NULL DEFAULT 'system';
ALTER TABLE password_reset_codes ADD COLUMN updated_at TEXT;
ALTER TABLE password_reset_codes ADD COLUMN updated_by TEXT;
