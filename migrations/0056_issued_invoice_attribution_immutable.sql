-- A06 follow-up: receipt-backed legacy invoice attribution, with the P02 canonical merge exception.
-- Match the 0035 managed-invoice boundary for period and due date. No historical rewrite.
-- Unconfirmed by owner; accountant and privacy/legal review needed before production.
CREATE TRIGGER billing_issued_invoice_attribution_immutable BEFORE UPDATE ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=OLD.id)
 AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND (NEW.period_start IS NOT OLD.period_start OR NEW.period_end IS NOT OLD.period_end OR NEW.due_date IS NOT OLD.due_date
 OR (NEW.family_id IS NOT OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL) OR NOT EXISTS(
  WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id)
  SELECT 1 FROM ancestors WHERE id=OLD.family_id))))
BEGIN SELECT RAISE(ABORT,'billing_issuance_immutable'); END;
