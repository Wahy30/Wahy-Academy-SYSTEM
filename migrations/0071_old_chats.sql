-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Local synthetic-only foundation. External IDs are opaque synthetic identifiers, not phone numbers.
CREATE TABLE old_chat_batches (
  id TEXT PRIMARY KEY, start_index INTEGER NOT NULL CHECK(typeof(start_index)='integer' AND start_index>=0),
  row_count INTEGER NOT NULL CHECK(typeof(row_count)='integer' AND row_count BETWEEN 1 AND 10),
  assignee_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(start_index,row_count), CHECK(start_index+row_count<=1800)
);
CREATE INDEX idx_old_chat_batches_assignee ON old_chat_batches(assignee_id);
CREATE TABLE old_chats (
  id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES old_chat_batches(id), external_id TEXT NOT NULL UNIQUE,
  job_id TEXT REFERENCES jobs(id), family_id TEXT REFERENCES families(id), phone_e164 TEXT, parent_name TEXT, raw_text TEXT,
  ai_category TEXT CHECK(ai_category IN ('schedule_interest','price_question','no_reply','opt_out')),
  priority TEXT CHECK(priority IN ('hot','warm','cold')), status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','classified','converted','failed','erased')),
  reason_key TEXT CHECK(reason_key IN ('importer_inactive','invalid_fixture','job_failed','family_erased','contact_removed')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK((status IN ('failed','erased') AND raw_text IS NULL AND phone_e164 IS NULL AND parent_name IS NULL) OR
    (status IN ('pending','classified','converted') AND raw_text IS NOT NULL AND length(raw_text) BETWEEN 1 AND 2000 AND phone_e164 IS NOT NULL AND parent_name IS NOT NULL)),
  CHECK(status NOT IN ('classified','converted') OR (ai_category IS NOT NULL AND priority IS NOT NULL)),
  CHECK(status<>'converted' OR family_id IS NOT NULL)
);
CREATE INDEX idx_old_chats_batch ON old_chats(batch_id);
CREATE INDEX idx_old_chats_job ON old_chats(job_id);
CREATE INDEX idx_old_chats_family ON old_chats(family_id);
CREATE INDEX idx_old_chats_phone ON old_chats(phone_e164);
CREATE INDEX idx_old_chats_status ON old_chats(status,created_at);
CREATE TRIGGER old_chats_closed_insert BEFORE INSERT ON old_chats
WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER old_chats_anon_insert BEFORE INSERT ON old_chats
WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER old_chats_anon_update BEFORE UPDATE ON old_chats
WHEN (NEW.raw_text IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.parent_name IS NOT NULL)
 AND EXISTS(SELECT 1 FROM families WHERE id IN (OLD.family_id,NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER old_chats_closed_update BEFORE UPDATE ON old_chats
WHEN EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND deleted_at IS NOT NULL AND anonymized_at IS NULL)
 AND (NEW.family_id IS NOT OLD.family_id OR NEW.raw_text IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.parent_name IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_closed'); END;
CREATE TRIGGER old_chats_terminal_guard BEFORE UPDATE ON old_chats
WHEN OLD.status IN ('erased','failed') AND ((OLD.status='erased' AND NEW.status<>'erased') OR NEW.status NOT IN ('erased','failed') OR NEW.raw_text IS NOT NULL OR NEW.phone_e164 IS NOT NULL OR NEW.parent_name IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
CREATE TRIGGER old_chats_identity_guard BEFORE UPDATE ON old_chats
WHEN NEW.external_id<>OLD.external_id OR NEW.batch_id<>OLD.batch_id
BEGIN SELECT RAISE(ABORT,'old_chat_identity'); END;
