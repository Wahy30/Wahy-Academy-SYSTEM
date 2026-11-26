-- UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only
-- E1: domain only. Pending requests are not payments, allocations, revenue or outbox events.
CREATE TABLE payment_requests (
  id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL REFERENCES families(id),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  paid_at TEXT NOT NULL CHECK (length(paid_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',paid_at) IS paid_at),
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK (length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  request_hash TEXT NOT NULL CHECK (length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  txn_ref_hash TEXT CHECK (txn_ref_hash IS NULL OR (length(txn_ref_hash)=64 AND txn_ref_hash NOT GLOB '*[^0-9a-f]*')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','rejected')),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK (created_by GLOB 'user:?*' OR created_by GLOB 'service:?*'),
  updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  decided_by TEXT CHECK (decided_by IS NULL OR (decided_by GLOB 'user:?*' AND decided_by<>created_by)),
  decided_at TEXT CHECK (decided_at IS NULL OR (length(decided_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',decided_at) IS decided_at)),
  -- Provisional reason codes: unconfirmed, owner to confirm. No free text.
  reason_code TEXT CHECK (reason_code IS NULL OR reason_code IN ('amount_mismatch','no_proof','wrong_account','duplicate','other')),
  confirmed_payment_id TEXT UNIQUE REFERENCES payments(id),
  UNIQUE(id,currency),
  CHECK ((status='pending' AND decided_by IS NULL AND decided_at IS NULL AND reason_code IS NULL AND confirmed_payment_id IS NULL)
      OR (status='rejected' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NOT NULL AND confirmed_payment_id IS NULL)
      OR (status='confirmed' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NULL AND confirmed_payment_id IS NOT NULL))
);
CREATE INDEX idx_payment_requests_family ON payment_requests(family_id,id);
CREATE INDEX idx_payment_requests_status ON payment_requests(status,id);
CREATE TABLE payment_request_allocations (
  id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  UNIQUE(request_id,invoice_id),
  FOREIGN KEY(request_id,currency) REFERENCES payment_requests(id,currency),
  FOREIGN KEY(invoice_id,currency) REFERENCES invoices(id,currency)
);
CREATE INDEX idx_request_allocations_invoice ON payment_request_allocations(invoice_id);
CREATE TRIGGER billing_request_insert_guard BEFORE INSERT ON payment_requests
WHEN NEW.status<>'pending' OR NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_request_unavailable'); END;
CREATE TRIGGER billing_request_no_delete BEFORE DELETE ON payment_requests
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
CREATE TRIGGER billing_request_no_rewrite BEFORE UPDATE ON payment_requests
WHEN NOT (
  NEW.id IS OLD.id AND NEW.amount IS OLD.amount AND NEW.currency IS OLD.currency AND NEW.paid_at IS OLD.paid_at
  AND NEW.idempotency_key_hash IS OLD.idempotency_key_hash AND NEW.request_hash IS OLD.request_hash AND NEW.txn_ref_hash IS OLD.txn_ref_hash
  AND NEW.created_at IS OLD.created_at AND NEW.created_by IS OLD.created_by AND NEW.deleted_at IS OLD.deleted_at
  AND (NEW.family_id IS OLD.family_id OR (NEW.status IS OLD.status AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE a.id=NEW.family_id AND f.merged_into_id IS NULL AND f.deleted_at IS NULL
  )))
  AND (OLD.status='pending' OR (NEW.status IS OLD.status AND NEW.decided_by IS OLD.decided_by AND NEW.decided_at IS OLD.decided_at AND NEW.reason_code IS OLD.reason_code AND NEW.confirmed_payment_id IS OLD.confirmed_payment_id))
)
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
-- Requests do not reserve invoice balances; only validate the requested allocation facts.
CREATE TRIGGER billing_request_allocation_guard BEFORE INSERT ON payment_request_allocations
WHEN NOT EXISTS(
  SELECT 1 FROM payment_requests r JOIN invoices i ON i.id=NEW.invoice_id AND i.family_id=r.family_id AND i.currency=r.currency
  JOIN families f ON f.id=r.family_id
  WHERE r.id=NEW.request_id AND r.currency=NEW.currency AND r.status='pending' AND r.created_by=NEW.created_by
    AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('open','partial')
    AND (SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=r.id)<10
    AND NEW.amount<=r.amount-COALESCE((SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=r.id),0)
)
BEGIN SELECT RAISE(ABORT,'billing_request_allocation_conflict'); END;
CREATE TRIGGER billing_request_allocation_no_update BEFORE UPDATE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
CREATE TRIGGER billing_request_allocation_no_delete BEFORE DELETE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
-- Confirmation must point to a matching live financial payment and the exact requested allocation set.
CREATE TRIGGER billing_request_confirm_guard BEFORE UPDATE OF status ON payment_requests
WHEN OLD.status='pending' AND NEW.status='confirmed' AND NOT EXISTS(
  SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id
  WHERE p.id=NEW.confirmed_payment_id AND p.family_id=NEW.family_id AND p.kind='payment' AND p.deleted_at IS NULL
    AND p.amount=NEW.amount AND p.currency=NEW.currency AND p.paid_at=NEW.paid_at AND p.created_by=NEW.decided_by
    AND p.idempotency_key_hash=NEW.idempotency_key_hash AND p.request_hash=NEW.request_hash AND p.txn_ref_hash IS NEW.txn_ref_hash
    AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND (SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=NEW.amount
    AND (SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=(SELECT COUNT(*) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM payment_request_allocations a WHERE a.request_id=NEW.id AND NOT EXISTS(
      SELECT 1 FROM payment_allocations b WHERE b.payment_id=p.id AND b.invoice_id=a.invoice_id AND b.currency=a.currency AND b.amount=a.amount AND b.deleted_at IS NULL
    ))
)
BEGIN SELECT RAISE(ABORT,'billing_request_confirmation_conflict'); END;
