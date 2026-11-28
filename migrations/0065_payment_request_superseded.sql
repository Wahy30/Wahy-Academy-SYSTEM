-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- SQLite does not support ADD COLUMN IF NOT EXISTS. The migration runner applies this once.
ALTER TABLE payment_requests ADD COLUMN superseded_payment_id TEXT REFERENCES payments(id);
CREATE INDEX IF NOT EXISTS idx_payment_requests_duplicate_check ON payment_requests(family_id,currency,amount,created_at) WHERE status='pending' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payments_duplicate_check ON payments(family_id,currency,amount,created_at) WHERE kind='payment' AND deleted_at IS NULL;
CREATE TRIGGER IF NOT EXISTS billing_request_supersede_insert_guard BEFORE INSERT ON payment_requests
WHEN NEW.superseded_payment_id IS NOT NULL OR EXISTS(SELECT 1 FROM payment_requests r WHERE r.superseded_payment_id IS NOT NULL AND (r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR r.txn_ref_hash=NEW.txn_ref_hash))
BEGIN SELECT RAISE(ABORT,'billing_request_supersede_conflict'); END;
CREATE TRIGGER IF NOT EXISTS billing_request_supersede_guard BEFORE UPDATE OF superseded_payment_id ON payment_requests
WHEN NEW.superseded_payment_id IS NOT OLD.superseded_payment_id AND NOT (
 OLD.status='pending' AND OLD.superseded_payment_id IS NULL AND NEW.status='rejected' AND NEW.reason_code='duplicate'
 AND NEW.superseded_payment_id IS NOT NULL AND NEW.reason_note IS ('superseded by payment '||NEW.superseded_payment_id)
 AND EXISTS(SELECT 1 FROM payments p WHERE p.id=NEW.superseded_payment_id AND p.kind='payment' AND p.deleted_at IS NULL
 AND p.family_id=NEW.family_id AND p.amount=NEW.amount AND p.currency=NEW.currency AND p.created_by=NEW.decided_by
 AND p.created_at=NEW.decided_at
 AND (SELECT COUNT(*) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)=(SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=NEW.id)
 AND (SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=NEW.amount
 AND NOT EXISTS(SELECT 1 FROM payment_request_allocations a WHERE a.request_id=NEW.id AND NOT EXISTS(SELECT 1 FROM payment_allocations b WHERE b.payment_id=p.id AND b.invoice_id=a.invoice_id AND b.amount=a.amount AND b.currency=a.currency AND b.deleted_at IS NULL)))
)
BEGIN SELECT RAISE(ABORT,'billing_request_supersede_conflict'); END;
