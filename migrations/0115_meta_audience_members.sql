-- تدقيق خصوصية ميتا: سجل بأعضاء الجمهور المرفوعين (hashes بس، ممنوع أي PII خام) عشان نقدر نشيل اللي بقاش مستحق.
CREATE TABLE meta_audience_members (
  audience_id TEXT NOT NULL,
  member_hash TEXT NOT NULL CHECK (length(member_hash) = 64 AND member_hash NOT GLOB '*[^0-9a-f]*'),
  audience_key TEXT NOT NULL CHECK (audience_key IN ('paid', 'current')),
  em_hash TEXT CHECK (em_hash IS NULL OR (length(em_hash) = 64 AND em_hash NOT GLOB '*[^0-9a-f]*')),
  ph_hash TEXT CHECK (ph_hash IS NULL OR (length(ph_hash) = 64 AND ph_hash NOT GLOB '*[^0-9a-f]*')),
  family_id TEXT NOT NULL,
  first_sent_at TEXT NOT NULL,
  last_sent_at TEXT NOT NULL,
  removed_at TEXT,
  remove_error TEXT CHECK (remove_error IS NULL OR length(remove_error) <= 120),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (audience_id, member_hash)
);
CREATE INDEX idx_meta_audience_members_pending ON meta_audience_members (audience_id, removed_at, last_sent_at);
CREATE INDEX idx_meta_audience_members_family ON meta_audience_members (family_id, removed_at);
ALTER TABLE meta_audience_runs ADD COLUMN removed_count INTEGER NOT NULL DEFAULT 0 CHECK (removed_count >= 0);
CREATE UNIQUE INDEX idx_meta_audience_runs_running ON meta_audience_runs (audience_key) WHERE status = 'running' AND deleted_at IS NULL;
