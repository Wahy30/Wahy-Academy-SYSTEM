-- A06: close the post-issuance monetary rewrite gap in 0050 for legacy receipt-backed invoices.
-- Managed drafts retain the 0035 guards. Unreceipted historical/import rows are out of scope.
-- No re-evaluation against today's cap, historical rewrite or change to derived status/family ownership.
-- Money logic reviewed by ChatGPT only, not an independent human review.
CREATE TRIGGER billing_issued_invoice_money_immutable BEFORE UPDATE ON invoices
WHEN (NEW.subtotal IS NOT OLD.subtotal OR NEW.discount_total IS NOT OLD.discount_total OR NEW.total IS NOT OLD.total OR NEW.currency IS NOT OLD.currency OR NEW.id IS NOT OLD.id)
 AND EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=OLD.id)
 AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billing_issuance_immutable'); END;
CREATE TRIGGER billing_issued_invoice_no_replace BEFORE INSERT ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_issuance_immutable'); END;
