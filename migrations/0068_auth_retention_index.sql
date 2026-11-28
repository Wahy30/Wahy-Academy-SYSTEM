-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Oldest-first retention candidate lookup. Sessions already have idx_user_sessions_expires.
CREATE INDEX idx_login_attempts_retention ON login_attempts(updated_at,id);
