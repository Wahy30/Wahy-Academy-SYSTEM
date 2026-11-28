-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Separate from generic settings/history. Ciphertext only; the master key stays in Worker secrets.
-- A disconnected integration retains only its encrypted account identity pin, never its token.
CREATE TABLE IF NOT EXISTS integration_credentials (
 id TEXT PRIMARY KEY, revision TEXT NOT NULL, account_ciphertext TEXT NOT NULL,
 token_ciphertext TEXT, test_job_id TEXT, updated_at TEXT NOT NULL,
 CHECK(length(revision)=26), CHECK(substr(account_ciphertext,1,3)='v1.'),
 CHECK(token_ciphertext IS NULL OR substr(token_ciphertext,1,3)='v1.'),
 CHECK(token_ciphertext IS NOT NULL OR test_job_id IS NULL)
);
