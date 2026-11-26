-- DOCUMENTATION ONLY: M-03 candidate, DO NOT apply or copy into migrations yet.
-- Unconfirmed, owner to confirm; reviewed by ChatGPT only, not independent human review.
-- Requires Claude Code takeover, reconciliation with refund/correction design and legacy fixture adaptation.
-- Existing payment request guards unchanged. No price logic. No blanket merge/erase ban.
-- Permit canonical forward family movement (including erased target), metadata timestamp on that move.
-- Invoice status allowed only if allocation-derived; void/correction rules remain unconfirmed.
CREATE TRIGGER m03_invoices_no_delete BEFORE DELETE ON invoices
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_invoices_no_replace BEFORE INSERT ON invoices
WHEN EXISTS(SELECT 1 FROM invoices r WHERE r.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_invoices_no_rewrite BEFORE UPDATE ON invoices
WHEN NOT (NEW.id IS OLD.id AND NEW.period_start IS OLD.period_start AND NEW.period_end IS OLD.period_end AND NEW.due_date IS OLD.due_date AND NEW.currency IS OLD.currency AND NEW.subtotal IS OLD.subtotal AND NEW.discount_total IS OLD.discount_total AND NEW.total IS OLD.total AND NEW.created_at IS OLD.created_at AND NEW.created_by IS OLD.created_by AND NEW.deleted_at IS OLD.deleted_at AND (NEW.family_id IS OLD.family_id OR EXISTS(
  WITH RECURSIVE lineage(id) AS (SELECT OLD.family_id UNION SELECT f.merged_into_id FROM families f JOIN lineage l ON f.id=l.id WHERE f.merged_into_id IS NOT NULL)
  SELECT 1 FROM lineage l JOIN families f ON f.id=l.id WHERE f.id=NEW.family_id AND f.merged_into_id IS NULL AND f.deleted_at IS NULL
)) AND (NEW.updated_at IS OLD.updated_at OR NEW.family_id IS NOT OLD.family_id OR NEW.status IS NOT OLD.status) AND (NEW.status IS OLD.status OR (NEW.family_id IS OLD.family_id AND OLD.status IN ('open','partial') AND ((NEW.status='partial' AND COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=OLD.id AND a.deleted_at IS NULL),0)>0 AND COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=OLD.id AND a.deleted_at IS NULL),0)<OLD.total) OR (NEW.status='paid' AND COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=OLD.id AND a.deleted_at IS NULL),0)=OLD.total)))))
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_invoice_lines_no_delete BEFORE DELETE ON invoice_lines
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_invoice_lines_no_replace BEFORE INSERT ON invoice_lines
WHEN EXISTS(SELECT 1 FROM invoice_lines r WHERE r.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_invoice_lines_no_update BEFORE UPDATE ON invoice_lines
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payments_no_delete BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payments_no_replace BEFORE INSERT ON payments
WHEN EXISTS(SELECT 1 FROM payments r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR (NEW.txn_ref_hash IS NOT NULL AND r.txn_ref_hash=NEW.txn_ref_hash))
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payments_no_rewrite BEFORE UPDATE ON payments
WHEN NOT (NEW.id IS OLD.id AND NEW.kind IS OLD.kind AND NEW.amount IS OLD.amount AND NEW.currency IS OLD.currency AND NEW.paid_at IS OLD.paid_at AND NEW.idempotency_key_hash IS OLD.idempotency_key_hash AND NEW.request_hash IS OLD.request_hash AND NEW.txn_ref_hash IS OLD.txn_ref_hash AND NEW.created_at IS OLD.created_at AND NEW.created_by IS OLD.created_by AND NEW.deleted_at IS OLD.deleted_at AND (NEW.family_id IS OLD.family_id OR EXISTS(
  WITH RECURSIVE lineage(id) AS (SELECT OLD.family_id UNION SELECT f.merged_into_id FROM families f JOIN lineage l ON f.id=l.id WHERE f.merged_into_id IS NOT NULL)
  SELECT 1 FROM lineage l JOIN families f ON f.id=l.id WHERE f.id=NEW.family_id AND f.merged_into_id IS NULL AND f.deleted_at IS NULL
)) AND (NEW.updated_at IS OLD.updated_at OR NEW.family_id IS NOT OLD.family_id))
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payment_allocations_no_delete BEFORE DELETE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payment_allocations_no_replace BEFORE INSERT ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_allocations r WHERE r.id=NEW.id OR (r.payment_id=NEW.payment_id AND r.invoice_id=NEW.invoice_id))
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
CREATE TRIGGER m03_payment_allocations_no_update BEFORE UPDATE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'billing_financial_append_only'); END;
