-- Finance routes pilot, CN-03 durable void idempotency. Unconfirmed, owner to confirm; fictional data only.
-- Same shape as 0063: hash of the UUIDv4 key (never the raw key), request-facts hash, actor. No family_id, no personal columns.
-- The row is appended to the same batch as voidConfirmedInvoice's own writes, so it exists iff the void committed.
CREATE TABLE invoice_draft_void_requests (
 key_hash TEXT PRIMARY KEY NOT NULL CHECK(length(key_hash)=64 AND key_hash NOT GLOB '*[^0-9a-f]*'),
 draft_id TEXT NOT NULL UNIQUE REFERENCES invoice_drafts(id),
 invoice_id TEXT NOT NULL REFERENCES invoices(id),
 request_hash TEXT NOT NULL CHECK(length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
 created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at)
);
CREATE INDEX idx_invoice_draft_void_requests_invoice ON invoice_draft_void_requests(invoice_id);
CREATE TRIGGER billing_void_requests_no_update BEFORE UPDATE ON invoice_draft_void_requests
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_void_requests_no_delete BEFORE DELETE ON invoice_draft_void_requests
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_void_requests_no_replace BEFORE INSERT ON invoice_draft_void_requests
WHEN EXISTS(SELECT 1 FROM invoice_draft_void_requests r WHERE r.key_hash=NEW.key_hash OR r.draft_id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
-- Only a draft voided (version 3) by the same actor for the same invoice can carry a void request row.
CREATE TRIGGER billing_void_requests_voided BEFORE INSERT ON invoice_draft_void_requests
WHEN NOT EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_drafts d ON d.id=h.draft_id
  WHERE h.draft_id=NEW.draft_id AND h.version=3 AND h.status='voided' AND h.created_by=NEW.created_by
  AND EXISTS(SELECT 1 FROM invoice_draft_history c WHERE c.draft_id=NEW.draft_id AND c.status='confirmed' AND c.invoice_id=NEW.invoice_id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
