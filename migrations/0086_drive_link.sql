-- Ahmed 29 Nov 2026: link Google Drive from the settings screen (no Worker secrets needed).
-- One row. Ciphertext only for the client secret, the one-time code and the refresh token; the master key stays in INTEGRATION_ENC_KEY.
CREATE TABLE IF NOT EXISTS drive_credentials (
  id TEXT PRIMARY KEY CHECK (id = 'gdrive'),
  revision TEXT NOT NULL CHECK (length(revision) = 26),
  client_id TEXT NOT NULL CHECK (length(client_id) BETWEEN 20 AND 200),
  client_secret_ciphertext TEXT NOT NULL CHECK (substr(client_secret_ciphertext, 1, 3) = 'v1.'),
  redirect_uri TEXT CHECK (redirect_uri IS NULL OR (substr(redirect_uri, 1, 8) = 'https://' OR substr(redirect_uri, 1, 16) = 'http://localhost') AND length(redirect_uri) <= 200),
  state_hash TEXT CHECK (state_hash IS NULL OR length(state_hash) = 64),
  state_user_id TEXT,
  state_expires_at TEXT,
  code_ciphertext TEXT CHECK (code_ciphertext IS NULL OR substr(code_ciphertext, 1, 3) = 'v1.'),
  link_job_id TEXT,
  refresh_token_ciphertext TEXT CHECK (refresh_token_ciphertext IS NULL OR substr(refresh_token_ciphertext, 1, 3) = 'v1.'),
  folder_id TEXT CHECK (folder_id IS NULL OR length(folder_id) BETWEEN 10 AND 200),
  linked_at TEXT,
  linked_by TEXT,
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 200),
  updated_at TEXT NOT NULL,
  CHECK ((refresh_token_ciphertext IS NULL) = (folder_id IS NULL))
);
