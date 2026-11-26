-- N1: widen the existing history allowlist without editing 0026; preserve all rows and guards.
CREATE TABLE settings_change_history_0027 (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=26 AND id GLOB '[0-7]*' AND id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  setting_key TEXT NOT NULL CHECK (setting_key IN ('finance.overdue_grace_days','finance.future_skew_minutes','finance.backdate_days_sales','finance.max_allocations','payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days','academic.capacity_block_percent','subscription.retry_key_retention_hours','notifications.quiet_hours_start','notifications.quiet_hours_end','notifications.max_send_attempts','notifications.retry_backoff_base_minutes','notifications.trial_reminder_24h_lead_hours','notifications.trial_reminder_1h_lead_hours')),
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
    WHEN 'notifications.quiet_hours_start' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 23 AND json_extract(new_value_json,'$') BETWEEN 0 AND 23
    WHEN 'notifications.quiet_hours_end' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 23 AND json_extract(new_value_json,'$') BETWEEN 0 AND 23
    WHEN 'notifications.max_send_attempts' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 5 AND json_extract(new_value_json,'$') BETWEEN 1 AND 5
    WHEN 'notifications.retry_backoff_base_minutes' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 60 AND json_extract(new_value_json,'$') BETWEEN 1 AND 60
    WHEN 'notifications.trial_reminder_24h_lead_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'notifications.trial_reminder_1h_lead_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    ELSE 0 END)
);
INSERT INTO settings_change_history_0027(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) SELECT id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from FROM settings_change_history;
DROP TABLE settings_change_history;
ALTER TABLE settings_change_history_0027 RENAME TO settings_change_history;
CREATE INDEX idx_settings_change_history_key_at ON settings_change_history(setting_key,changed_at,id);
CREATE TRIGGER settings_history_no_update BEFORE UPDATE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
CREATE TRIGGER settings_history_no_delete BEFORE DELETE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
-- INSERT OR REPLACE must not bypass append-only even when recursive_triggers is off.
CREATE TRIGGER settings_history_no_replace BEFORE INSERT ON settings_change_history
WHEN EXISTS(SELECT 1 FROM settings_change_history WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;

-- N1: staff tasks owns notification intents; no message bodies, destinations or live integration.
CREATE TABLE notification_queue (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=26 AND id GLOB '[0-7]*' AND id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  family_id TEXT NOT NULL REFERENCES families(id),
  trial_id TEXT NOT NULL REFERENCES trials(id),
  kind TEXT NOT NULL CHECK (kind IN ('trial_reminder_24h','trial_reminder_1h')),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','email')),
  template_key TEXT NOT NULL CHECK (template_key=kind),
  language TEXT CHECK (language IS NULL OR language IN ('ar','en')),
  dedupe_key TEXT NOT NULL UNIQUE CHECK (dedupe_key=trial_id||':'||kind||':'||channel),
  scheduled_at TEXT NOT NULL CHECK (length(scheduled_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',scheduled_at) IS scheduled_at),
  expires_at TEXT NOT NULL CHECK (length(expires_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',expires_at) IS expires_at AND expires_at>scheduled_at),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','sent','cancelled','dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (typeof(attempts)='integer' AND attempts BETWEEN 0 AND 5),
  next_attempt_at TEXT NOT NULL CHECK (length(next_attempt_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',next_attempt_at) IS next_attempt_at AND next_attempt_at>=scheduled_at),
  lease_until TEXT CHECK (lease_until IS NULL OR (length(lease_until)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',lease_until) IS lease_until)),
  lease_token TEXT CHECK (lease_token IS NULL OR (length(lease_token)=26 AND lease_token GLOB '[0-7]*' AND lease_token NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*')),
  external_id TEXT CHECK (external_id IS NULL OR (length(external_id)=26 AND external_id GLOB '[0-7]*' AND external_id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*')),
  last_error_code TEXT CHECK (last_error_code IS NULL OR (length(last_error_code) BETWEEN 1 AND 64 AND last_error_code GLOB '[a-z]*' AND last_error_code NOT GLOB '*[^a-z0-9_]*')),
  created_at TEXT NOT NULL CHECK (length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
  created_by TEXT,
  updated_at TEXT NOT NULL CHECK (length(updated_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',updated_at) IS updated_at),
  deleted_at TEXT CHECK (deleted_at IS NULL),
  CHECK ((status='leased' AND attempts>0 AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (status<>'leased' AND lease_token IS NULL AND lease_until IS NULL)),
  CHECK ((status='sent' AND attempts>0 AND external_id IS NOT NULL) OR (status<>'sent' AND external_id IS NULL)),
  CHECK (status<>'dead_letter' OR (attempts>0 AND last_error_code IS NOT NULL))
);
CREATE INDEX idx_notification_queue_family ON notification_queue(family_id);
CREATE INDEX idx_notification_queue_trial ON notification_queue(trial_id);
CREATE INDEX idx_notification_queue_due ON notification_queue(status,next_attempt_at);
CREATE INDEX idx_notification_queue_lease ON notification_queue(status,lease_until);
CREATE INDEX idx_notification_queue_expiry ON notification_queue(status,expires_at);
CREATE UNIQUE INDEX uq_notification_queue_external ON notification_queue(channel,external_id) WHERE external_id IS NOT NULL;
CREATE TRIGGER notification_queue_no_replace BEFORE INSERT ON notification_queue
WHEN EXISTS(SELECT 1 FROM notification_queue WHERE id=NEW.id OR dedupe_key=NEW.dedupe_key OR (channel=NEW.channel AND external_id=NEW.external_id))
BEGIN SELECT RAISE(ABORT,'notification_queue_append_only'); END;
CREATE TRIGGER notification_queue_insert_guard BEFORE INSERT ON notification_queue
WHEN NEW.status<>'pending' OR NEW.attempts<>0 OR NEW.last_error_code IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM families f JOIN trials t ON t.family_id=f.id
  WHERE f.id=NEW.family_id AND t.id=NEW.trial_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out=0
    AND t.deleted_at IS NULL AND t.status='booked' AND NEW.expires_at<=t.starts_at
)
BEGIN SELECT RAISE(ABORT,'notification_queue_unavailable'); END;
CREATE TRIGGER notification_queue_no_delete BEFORE DELETE ON notification_queue
BEGIN SELECT RAISE(ABORT,'notification_queue_append_only'); END;
-- A canonical merge is the only allowed family reassignment (including terminal rows).
CREATE TRIGGER notification_queue_family_move BEFORE UPDATE OF family_id ON notification_queue
WHEN NEW.family_id IS NOT OLD.family_id AND NOT EXISTS(
  WITH RECURSIVE ancestors(id) AS (
    SELECT id FROM families WHERE merged_into_id=NEW.family_id
    UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id
  ) SELECT 1 FROM ancestors WHERE id=OLD.family_id
    AND EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND merged_into_id IS NULL AND deleted_at IS NULL)
)
BEGIN SELECT RAISE(ABORT,'notification_queue_family_move'); END;
CREATE TRIGGER notification_queue_intent_locked BEFORE UPDATE ON notification_queue
WHEN NEW.id IS NOT OLD.id OR NEW.trial_id IS NOT OLD.trial_id OR NEW.kind IS NOT OLD.kind OR NEW.channel IS NOT OLD.channel
  OR NEW.template_key IS NOT OLD.template_key OR NEW.language IS NOT OLD.language OR NEW.dedupe_key IS NOT OLD.dedupe_key
  OR NEW.scheduled_at IS NOT OLD.scheduled_at OR NEW.expires_at IS NOT OLD.expires_at
  OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at
BEGIN SELECT RAISE(ABORT,'notification_queue_intent_locked'); END;
CREATE TRIGGER notification_queue_status_guard BEFORE UPDATE ON notification_queue
WHEN (OLD.status IN ('sent','cancelled','dead_letter') AND (
      NEW.status IS NOT OLD.status OR NEW.attempts IS NOT OLD.attempts OR NEW.next_attempt_at IS NOT OLD.next_attempt_at
      OR NEW.lease_until IS NOT OLD.lease_until OR NEW.lease_token IS NOT OLD.lease_token OR NEW.external_id IS NOT OLD.external_id
      OR NEW.last_error_code IS NOT OLD.last_error_code OR (NEW.family_id IS OLD.family_id AND NEW.updated_at IS NOT OLD.updated_at)))
  OR (OLD.status='pending' AND NEW.status NOT IN ('pending','leased','cancelled'))
  OR (OLD.status='leased' AND NEW.status NOT IN ('leased','pending','sent','cancelled','dead_letter'))
  OR NEW.attempts<OLD.attempts
BEGIN SELECT RAISE(ABORT,'notification_queue_transition'); END;
-- Closed/opted-out families cannot acquire actionable state or newly record provider acceptance.
-- Historical sent rows may still undergo the canonical metadata-only merge.
CREATE TRIGGER notification_queue_active_guard BEFORE UPDATE ON notification_queue
WHEN OLD.status IN ('pending','leased') AND NEW.status IN ('pending','leased','sent') AND NOT EXISTS(
  SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NULL AND merged_into_id IS NULL AND anonymized_at IS NULL AND contact_opt_out=0
)
BEGIN SELECT RAISE(ABORT,'notification_queue_unavailable'); END;
