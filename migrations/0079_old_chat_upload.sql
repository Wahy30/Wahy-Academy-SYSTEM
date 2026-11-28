-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- One historical archive per environment; existing 1800-row/10-row bounds remain intact.
ALTER TABLE old_chat_batches ADD COLUMN archive_key TEXT;
ALTER TABLE old_chat_batches ADD COLUMN archive_total INTEGER CHECK(archive_total BETWEEN 1 AND 1800);
ALTER TABLE old_chat_batches ADD COLUMN chunk_digest TEXT;
CREATE INDEX idx_old_chat_batches_archive ON old_chat_batches(archive_key,start_index);
ALTER TABLE old_chats ADD COLUMN ai_reserved_day TEXT;
ALTER TABLE old_chats ADD COLUMN ai_reserved_neurons INTEGER NOT NULL DEFAULT 0 CHECK(ai_reserved_neurons>=0);
CREATE INDEX idx_old_chats_ai_day ON old_chats(ai_reserved_day);
