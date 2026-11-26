-- Pilot invoice issuance receipt only. Unconfirmed, owner to confirm; reviewed by ChatGPT only.
-- No existing financial table is altered. Receipts follow invoice ownership indirectly (including merges).
CREATE TABLE invoice_issuances (
  id TEXT PRIMARY KEY NOT NULL,
  invoice_id TEXT NOT NULL UNIQUE REFERENCES invoices(id),
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK (length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  request_hash TEXT NOT NULL CHECK (length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK (created_by GLOB 'user:?*')
);
CREATE TRIGGER billing_issuance_no_update BEFORE UPDATE ON invoice_issuances
BEGIN SELECT RAISE(ABORT,'billing_issuance_append_only'); END;
CREATE TRIGGER billing_issuance_no_delete BEFORE DELETE ON invoice_issuances
BEGIN SELECT RAISE(ABORT,'billing_issuance_append_only'); END;
-- SQLite REPLACE may delete without firing DELETE triggers; intercept every unique key before insertion.
CREATE TRIGGER billing_issuance_no_replace BEFORE INSERT ON invoice_issuances
WHEN EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.id=NEW.id OR r.invoice_id=NEW.invoice_id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_issuance_conflict'); END;
