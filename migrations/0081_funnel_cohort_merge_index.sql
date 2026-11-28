-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Cohort snapshots invalidate at the synchronous family merge, before pipeline history moves.
CREATE INDEX idx_daily_stats_family_merge_audit ON audit_log(entity,action) WHERE entity='families' AND action='merge';
