-- Step 4: core-owned append-only history for registered configuration keys only.
-- All nine current registry values are integers. Expand this allowlist only with a reviewed registry migration.
CREATE TABLE settings_change_history (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=26 AND id GLOB '[0-7]*' AND id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  setting_key TEXT NOT NULL CHECK (setting_key IN ('finance.overdue_grace_days','finance.future_skew_minutes','finance.backdate_days_sales','finance.max_allocations','payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days','academic.capacity_block_percent','subscription.retry_key_retention_hours')),
  old_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(old_value_json) THEN json_type(old_value_json)='integer' ELSE 0 END),
  new_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(new_value_json) THEN json_type(new_value_json)='integer' ELSE 0 END),
  changed_by TEXT NOT NULL CHECK (substr(changed_by,1,5)='user:' AND length(trim(substr(changed_by,6)))>0),
  changed_at TEXT NOT NULL CHECK (length(changed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',changed_at) IS changed_at),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200 AND length(reason)<=200 AND instr(reason,char(0))=0),
  effective_from TEXT NOT NULL CHECK (effective_from=changed_at),
  CHECK (json_extract(old_value_json,'$')<>json_extract(new_value_json,'$')),
  CHECK (CASE setting_key
    WHEN 'finance.overdue_grace_days' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 30 AND json_extract(new_value_json,'$') BETWEEN 0 AND 30
    WHEN 'finance.future_skew_minutes' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 5 AND json_extract(new_value_json,'$') BETWEEN 0 AND 5
    WHEN 'finance.backdate_days_sales' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 30 AND json_extract(new_value_json,'$') BETWEEN 0 AND 30
    WHEN 'finance.max_allocations' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 50 AND json_extract(new_value_json,'$') BETWEEN 1 AND 50
    WHEN 'payment.request_reminder_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'payment.request_escalation_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 30 AND json_extract(new_value_json,'$') BETWEEN 1 AND 30
    WHEN 'payment.request_late_review_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 90 AND json_extract(new_value_json,'$') BETWEEN 1 AND 90
    WHEN 'academic.capacity_block_percent' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 100 AND json_extract(new_value_json,'$') BETWEEN 1 AND 100
    WHEN 'subscription.retry_key_retention_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    ELSE 0 END)
);
CREATE INDEX idx_settings_change_history_key_at ON settings_change_history(setting_key,changed_at,id);
CREATE TRIGGER settings_history_no_update BEFORE UPDATE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
CREATE TRIGGER settings_history_no_delete BEFORE DELETE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
-- INSERT OR REPLACE must not bypass append-only even when recursive_triggers is off.
CREATE TRIGGER settings_history_no_replace BEFORE INSERT ON settings_change_history
WHEN EXISTS(SELECT 1 FROM settings_change_history WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
