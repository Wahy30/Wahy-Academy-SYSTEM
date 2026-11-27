-- R2-08: preserve recognition instant for receipt-backed invoices; historical imports remain A06.
CREATE TRIGGER billing_issued_invoice_created_at_immutable BEFORE UPDATE ON invoices
WHEN NEW.created_at IS NOT OLD.created_at AND EXISTS(SELECT 1 FROM invoice_issuances r WHERE r.invoice_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billing_issuance_immutable'); END;
