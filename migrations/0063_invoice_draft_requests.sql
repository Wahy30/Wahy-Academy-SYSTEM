-- Finance routes pilot (INV-02 durable idempotency, AC-G07). Unconfirmed, owner to confirm; fictional data only.
-- One row per accepted create request: hash of the UUIDv4 key (never the raw key), normalized-facts hash and actor.
-- No family_id and no personal columns: the draft row carries the family reference.
CREATE TABLE invoice_draft_requests (
 key_hash TEXT PRIMARY KEY NOT NULL CHECK(length(key_hash)=64 AND key_hash NOT GLOB '*[^0-9a-f]*'),
 draft_id TEXT NOT NULL UNIQUE REFERENCES invoice_drafts(id),
 request_hash TEXT NOT NULL CHECK(length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
 created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at)
);
CREATE TRIGGER billing_draft_requests_no_update BEFORE UPDATE ON invoice_draft_requests
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_requests_no_delete BEFORE DELETE ON invoice_draft_requests
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
-- The request must point at a version-1 root draft created by the same actor.
CREATE TRIGGER billing_draft_requests_root BEFORE INSERT ON invoice_draft_requests
WHEN NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.parent_id IS NULL AND d.root_id=d.id AND d.created_by=NEW.created_by)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
