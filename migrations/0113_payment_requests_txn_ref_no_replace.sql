-- Codex review of PR #37 (relayed 2:14 AM, verified at tip with a failing test before this fix):
-- the 0102 no-replace guard on payment_requests misses idx_payment_requests_txn_ref_unique (0064).
-- INSERT OR REPLACE with a fresh id and idempotency key but the same non-null txn_ref_hash deleted the
-- original request through the unique index and wrote the replacement. Add txn_ref_hash to the predicate.
DROP TRIGGER billing_payment_requests_no_replace;
CREATE TRIGGER billing_payment_requests_no_replace BEFORE INSERT ON payment_requests
WHEN EXISTS(SELECT 1 FROM payment_requests x WHERE x.id=NEW.id OR x.idempotency_key_hash=NEW.idempotency_key_hash OR (NEW.confirmed_payment_id IS NOT NULL AND x.confirmed_payment_id=NEW.confirmed_payment_id) OR (NEW.txn_ref_hash IS NOT NULL AND x.txn_ref_hash=NEW.txn_ref_hash))
BEGIN SELECT RAISE(ABORT,'billing_payment_request_immutable'); END;
