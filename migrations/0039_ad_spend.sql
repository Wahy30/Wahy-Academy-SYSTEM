-- Phase G1: billing-only spend registry, normalized observations and immutable signed expenses.
-- Unconfirmed, owner to confirm. No legacy Meta spend migration or network access.
CREATE TABLE ad_spend_accounts (
 id TEXT PRIMARY KEY NOT NULL, platform TEXT NOT NULL CHECK(length(platform) BETWEEN 1 AND 64 AND platform NOT GLOB '*[^a-z0-9_]*'),
 platform_account_id TEXT NOT NULL CHECK(length(platform_account_id) BETWEEN 1 AND 128 AND platform_account_id NOT GLOB '*[^a-zA-Z0-9_:-]*'), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL,
 UNIQUE(platform,platform_account_id), UNIQUE(id,currency)
);
CREATE TABLE ad_spend_account_history (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL REFERENCES ad_spend_accounts(id),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991), sync_start_date TEXT CHECK(sync_start_date IS NULL OR (length(sync_start_date)=10 AND date(sync_start_date,'+0 days') IS sync_start_date)),
 active INTEGER NOT NULL CHECK(typeof(active)='integer' AND active IN (0,1)), created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL,
 UNIQUE(account_id,version)
);
CREATE TABLE ad_spend_observations (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, account_version INTEGER NOT NULL,
 day TEXT NOT NULL CHECK(length(day)=10 AND date(day,'+0 days') IS day), campaign_key TEXT NOT NULL CHECK(length(campaign_key) BETWEEN 1 AND 128 AND campaign_key NOT GLOB '*[^a-zA-Z0-9_:-]*'), currency TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 0 AND 9007199254740991), delta INTEGER NOT NULL CHECK(typeof(delta)='integer' AND delta BETWEEN -9007199254740991 AND 9007199254740991),
 previous_id TEXT REFERENCES ad_spend_observations(id), observed_at TEXT NOT NULL CHECK(length(observed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',observed_at) IS observed_at),
 idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'), created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL,
 FOREIGN KEY(account_id,currency) REFERENCES ad_spend_accounts(id,currency),
 FOREIGN KEY(account_id,account_version) REFERENCES ad_spend_account_history(account_id,version),
 UNIQUE(account_id,day,campaign_key,observed_at)
);
CREATE INDEX idx_ad_observations_latest ON ad_spend_observations(account_id,day,campaign_key,observed_at DESC);
CREATE TABLE ad_spend_entries (
 id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, account_version INTEGER NOT NULL,
 day TEXT NOT NULL CHECK(length(day)=10 AND date(day,'+0 days') IS day), campaign_key TEXT NOT NULL CHECK(length(campaign_key) BETWEEN 1 AND 128 AND campaign_key NOT GLOB '*[^a-zA-Z0-9_:-]*'), currency TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN -9007199254740991 AND 9007199254740991), kind TEXT NOT NULL CHECK(kind IN ('base','adjustment')),
 source TEXT NOT NULL CHECK(source IN ('api','manual')), reason_code TEXT CHECK(reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*')),
 observation_id TEXT UNIQUE REFERENCES ad_spend_observations(id), observed_at TEXT NOT NULL CHECK(length(observed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',observed_at) IS observed_at),
 idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'), created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL,
 CHECK((kind='base' AND amount>=0) OR (kind='adjustment' AND amount<>0 AND reason_code IS NOT NULL)),
 CHECK((source='api')=(observation_id IS NOT NULL)),
 FOREIGN KEY(account_id,currency) REFERENCES ad_spend_accounts(id,currency),
 FOREIGN KEY(account_id,account_version) REFERENCES ad_spend_account_history(account_id,version)
);
CREATE UNIQUE INDEX idx_ad_spend_base ON ad_spend_entries(account_id,day,campaign_key) WHERE kind='base';
CREATE INDEX idx_ad_spend_day ON ad_spend_entries(account_id,day,campaign_key);
CREATE VIEW ad_spend_account_state AS
SELECT a.id,a.platform,a.platform_account_id,a.currency,h.version,h.sync_start_date,h.active
FROM ad_spend_accounts a JOIN ad_spend_account_history h ON h.account_id=a.id
WHERE h.version=(SELECT MAX(x.version) FROM ad_spend_account_history x WHERE x.account_id=a.id);
CREATE TRIGGER billing_ad_spend_accounts_no_update BEFORE UPDATE ON ad_spend_accounts
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_accounts_no_delete BEFORE DELETE ON ad_spend_accounts
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_accounts_no_replace BEFORE INSERT ON ad_spend_accounts
WHEN EXISTS(SELECT 1 FROM ad_spend_accounts r WHERE r.id=NEW.id OR (r.platform=NEW.platform AND r.platform_account_id=NEW.platform_account_id))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_accounts_actor BEFORE INSERT ON ad_spend_accounts
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_account_history_no_update BEFORE UPDATE ON ad_spend_account_history
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_account_history_no_delete BEFORE DELETE ON ad_spend_account_history
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_account_history_no_replace BEFORE INSERT ON ad_spend_account_history
WHEN EXISTS(SELECT 1 FROM ad_spend_account_history r WHERE r.id=NEW.id OR (r.account_id=NEW.account_id AND r.version=NEW.version))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_account_history_actor BEFORE INSERT ON ad_spend_account_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_observations_no_update BEFORE UPDATE ON ad_spend_observations
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_observations_no_delete BEFORE DELETE ON ad_spend_observations
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_observations_no_replace BEFORE INSERT ON ad_spend_observations
WHEN EXISTS(SELECT 1 FROM ad_spend_observations r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR (r.account_id=NEW.account_id AND r.day=NEW.day AND r.campaign_key=NEW.campaign_key AND r.observed_at=NEW.observed_at))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_observations_actor BEFORE INSERT ON ad_spend_observations
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_entries_no_update BEFORE UPDATE ON ad_spend_entries
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_entries_no_delete BEFORE DELETE ON ad_spend_entries
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_entries_no_replace BEFORE INSERT ON ad_spend_entries
WHEN EXISTS(SELECT 1 FROM ad_spend_entries r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR r.observation_id=NEW.observation_id OR (r.account_id=NEW.account_id AND r.day=NEW.day AND r.campaign_key=NEW.campaign_key AND r.kind='base' AND NEW.kind='base'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_entries_actor BEFORE INSERT ON ad_spend_entries
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_account_version BEFORE INSERT ON ad_spend_account_history
WHEN NEW.version<>COALESCE((SELECT MAX(h.version) FROM ad_spend_account_history h WHERE h.account_id=NEW.account_id),0)+1
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_account_cutover_fixed BEFORE INSERT ON ad_spend_account_history
WHEN EXISTS(SELECT 1 FROM ad_spend_account_history h WHERE h.account_id=NEW.account_id AND h.sync_start_date IS NOT NULL AND h.sync_start_date IS NOT NEW.sync_start_date)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_account_cutover_overlap BEFORE INSERT ON ad_spend_account_history
WHEN NEW.sync_start_date IS NOT NULL AND EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.account_id=NEW.account_id AND e.kind='base' AND e.source='manual' AND e.day>=NEW.sync_start_date)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_account BEFORE INSERT ON ad_spend_observations
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_accounts a JOIN ad_spend_account_history h ON h.account_id=a.id WHERE a.id=NEW.account_id AND a.currency=NEW.currency AND h.version=NEW.account_version AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM ad_spend_account_history x WHERE x.account_id=a.id) AND h.sync_start_date IS NOT NULL AND NEW.day>=h.sync_start_date)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_level BEFORE INSERT ON ad_spend_observations
WHEN EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND (e.campaign_key='account')<>(NEW.campaign_key='account')) OR EXISTS(SELECT 1 FROM ad_spend_observations e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND (e.campaign_key='account')<>(NEW.campaign_key='account'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_latest BEFORE INSERT ON ad_spend_observations
WHEN NEW.previous_id IS NOT (SELECT o.id FROM ad_spend_observations o WHERE o.account_id=NEW.account_id AND o.day=NEW.day AND o.campaign_key=NEW.campaign_key ORDER BY o.observed_at DESC LIMIT 1)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_time BEFORE INSERT ON ad_spend_observations
WHEN EXISTS(SELECT 1 FROM ad_spend_observations o WHERE o.id=NEW.previous_id AND o.observed_at>=NEW.observed_at)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_delta BEFORE INSERT ON ad_spend_observations
WHEN NEW.delta IS NOT NEW.amount-COALESCE((SELECT o.amount FROM ad_spend_observations o WHERE o.id=NEW.previous_id),0)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_account BEFORE INSERT ON ad_spend_entries
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_accounts a JOIN ad_spend_account_history h ON h.account_id=a.id WHERE a.id=NEW.account_id AND a.currency=NEW.currency AND h.version=NEW.account_version AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM ad_spend_account_history x WHERE x.account_id=a.id))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_level BEFORE INSERT ON ad_spend_entries
WHEN EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND (e.campaign_key='account')<>(NEW.campaign_key='account')) OR EXISTS(SELECT 1 FROM ad_spend_observations e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND (e.campaign_key='account')<>(NEW.campaign_key='account'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_adjustment_base BEFORE INSERT ON ad_spend_entries
WHEN NEW.kind='adjustment' AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND e.campaign_key=NEW.campaign_key AND e.kind='base')
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_manual_base BEFORE INSERT ON ad_spend_entries
WHEN NEW.source='manual' AND NEW.kind='base' AND EXISTS(SELECT 1 FROM ad_spend_account_history h WHERE h.account_id=NEW.account_id AND h.version=NEW.account_version AND h.sync_start_date IS NOT NULL AND NEW.day>=h.sync_start_date)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_manual_api_day BEFORE INSERT ON ad_spend_entries
WHEN NEW.source='manual' AND EXISTS(SELECT 1 FROM ad_spend_account_history h WHERE h.account_id=NEW.account_id AND h.version=NEW.account_version AND h.sync_start_date IS NOT NULL AND NEW.day>=h.sync_start_date) AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.account_id=NEW.account_id AND e.day=NEW.day AND e.campaign_key=NEW.campaign_key AND e.kind='base' AND e.source='api')
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_api_observation BEFORE INSERT ON ad_spend_entries
WHEN NEW.source='api' AND NOT EXISTS(SELECT 1 FROM ad_spend_observations o WHERE o.id=NEW.observation_id AND (o.account_id,o.account_version,o.day,o.campaign_key,o.currency)=(NEW.account_id,NEW.account_version,NEW.day,NEW.campaign_key,NEW.currency) AND o.delta=NEW.amount AND o.observed_at=NEW.observed_at AND o.idempotency_key_hash=NEW.idempotency_key_hash AND o.created_by=NEW.created_by)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_api_kind BEFORE INSERT ON ad_spend_entries
WHEN NEW.source='api' AND NOT EXISTS(SELECT 1 FROM ad_spend_observations o WHERE o.id=NEW.observation_id AND ((o.previous_id IS NULL AND NEW.kind='base' AND NEW.reason_code IS NULL) OR (o.previous_id IS NOT NULL AND NEW.kind='adjustment' AND NEW.reason_code='platform_restatement')))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_entry_api_cutover BEFORE INSERT ON ad_spend_entries
WHEN NEW.source='api' AND NOT EXISTS(SELECT 1 FROM ad_spend_accounts a JOIN ad_spend_account_history h ON h.account_id=a.id WHERE a.id=NEW.account_id AND a.currency=NEW.currency AND h.version=NEW.account_version AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM ad_spend_account_history x WHERE x.account_id=a.id) AND h.sync_start_date IS NOT NULL AND NEW.day>=h.sync_start_date)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_observation_predecessor_complete BEFORE INSERT ON ad_spend_observations
WHEN EXISTS(SELECT 1 FROM ad_spend_observations o WHERE o.id=NEW.previous_id AND (o.previous_id IS NULL OR o.delta<>0) AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.observation_id=o.id))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
