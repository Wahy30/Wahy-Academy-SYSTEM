-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
ALTER TABLE tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991);
CREATE TRIGGER IF NOT EXISTS tasks_bump_version AFTER UPDATE ON tasks
WHEN NEW.version=OLD.version
BEGIN
  UPDATE tasks SET version=OLD.version+1 WHERE id=NEW.id;
END;
CREATE TABLE IF NOT EXISTS task_write_requests (
  key_hash TEXT PRIMARY KEY NOT NULL CHECK(length(key_hash)=64 AND key_hash NOT GLOB '*[^0-9a-f]*'),
  request_hash TEXT NOT NULL CHECK(length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  task_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS task_write_requests_no_update BEFORE UPDATE ON task_write_requests
BEGIN SELECT RAISE(ABORT,'task_write_requests append-only'); END;
CREATE TRIGGER IF NOT EXISTS task_write_requests_no_delete BEFORE DELETE ON task_write_requests
BEGIN SELECT RAISE(ABORT,'task_write_requests append-only'); END;
CREATE TRIGGER IF NOT EXISTS task_write_requests_no_replace BEFORE INSERT ON task_write_requests
WHEN EXISTS(SELECT 1 FROM task_write_requests WHERE key_hash=NEW.key_hash)
BEGIN SELECT RAISE(ABORT,'task_write_requests append-only'); END;
