-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
ALTER TABLE events ADD COLUMN next_attempt_at TEXT;
ALTER TABLE events ADD COLUMN failure_kind TEXT CHECK (failure_kind IN ('invalid_payload','handler_failure'));
-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
CREATE INDEX IF NOT EXISTS idx_events_retry_due ON events(status, next_attempt_at, attempts, at);
