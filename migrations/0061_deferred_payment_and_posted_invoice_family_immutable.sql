-- R2-09: canonical merge ownership only. Same lineage exception as 0035/0056.
-- Existing receipt-backed and managed invoice guards remain; extend to posted legacy invoices without receipt.
CREATE TRIGGER billing_deferred_payment_family_immutable BEFORE UPDATE ON payments
WHEN NEW.family_id IS NOT OLD.family_id AND EXISTS(SELECT 1 FROM payment_posting_deferrals d WHERE d.payment_id=OLD.id)
 AND (NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL) OR NOT EXISTS(
 WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id)
 SELECT 1 FROM ancestors WHERE id=OLD.family_id))
BEGIN SELECT RAISE(ABORT,'billing_payment_deferral_immutable'); END;
CREATE TRIGGER billing_posted_legacy_invoice_family_immutable BEFORE UPDATE ON invoices
WHEN NEW.family_id IS NOT OLD.family_id
 AND NOT EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=OLD.id)
 AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted')
 AND (NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL) OR NOT EXISTS(
 WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id)
 SELECT 1 FROM ancestors WHERE id=OLD.family_id))
BEGIN SELECT RAISE(ABORT,'billing_issuance_immutable'); END;
