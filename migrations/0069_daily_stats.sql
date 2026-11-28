-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Reports-owned, append-only aggregate cells. A correction is a new source_version, never a rewrite.
-- Money metrics use money.* and explicit ISO-style currency; integers are minor units, never FX-converted here.
CREATE TABLE daily_stats (
  stat_date TEXT NOT NULL CHECK (length(stat_date)=10 AND date(stat_date,'+0 days') IS stat_date),
  metric_key TEXT NOT NULL CHECK (length(metric_key) BETWEEN 1 AND 96 AND metric_key NOT GLOB '*[^a-z0-9._-]*'),
  currency TEXT CHECK (currency IS NULL OR currency GLOB '[A-Z][A-Z][A-Z]'),
  value INTEGER NOT NULL CHECK (typeof(value)='integer' AND value BETWEEN -9007199254740991 AND 9007199254740991),
  source_version INTEGER NOT NULL CHECK (typeof(source_version)='integer' AND source_version BETWEEN 0 AND 9007199254740991),
  CHECK (metric_key NOT LIKE 'money.%' OR currency IS NOT NULL),
  CHECK (metric_key NOT LIKE 'funnel.%' OR (currency IS NULL AND value>=0))
);
CREATE UNIQUE INDEX uq_daily_stats_cell ON daily_stats(stat_date,metric_key,COALESCE(currency,''),source_version);
CREATE TRIGGER daily_stats_no_update BEFORE UPDATE ON daily_stats
BEGIN SELECT RAISE(ABORT,'daily_stats is append-only'); END;
CREATE TRIGGER daily_stats_no_delete BEFORE DELETE ON daily_stats
BEGIN SELECT RAISE(ABORT,'daily_stats is append-only'); END;
-- Guard REPLACE as well as direct UPDATE/DELETE (recursive_triggers need not be on).
CREATE TRIGGER daily_stats_no_replace BEFORE INSERT ON daily_stats
WHEN EXISTS (SELECT 1 FROM daily_stats WHERE stat_date=NEW.stat_date AND metric_key=NEW.metric_key AND COALESCE(currency,'')=COALESCE(NEW.currency,'') AND source_version=NEW.source_version)
BEGIN SELECT RAISE(ABORT,'daily_stats is append-only'); END;
-- Indexed watermarks, not live DISTINCT scans: one rowid seek per UTC day and one for audited merges.
CREATE INDEX idx_daily_stats_source_utc_day ON stage_history(substr(at,1,10));
CREATE INDEX idx_daily_stats_merge_audit ON audit_log(entity,action) WHERE entity='stage_history' AND action='merge';
