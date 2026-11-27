-- AUD-003: a recorded allocation cannot be moved to a different invoice by UPDATE.
-- Forward-only, no historical row rewrite. Other columns retain existing guards.
-- A06 separately reviews remaining allocation immutability (including delete/replace).
CREATE TRIGGER billing_allocation_invoice_immutable BEFORE UPDATE ON payment_allocations
WHEN NEW.invoice_id IS NOT OLD.invoice_id
BEGIN SELECT RAISE(ABORT,'billing_allocation_immutable'); END;
