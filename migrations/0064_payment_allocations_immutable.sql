-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- A06: allocations are recorded financial facts; corrections use separate records.
-- Forward-only: existing rows remain untouched.
CREATE TRIGGER billing_allocation_no_update BEFORE UPDATE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'billing_allocation_immutable'); END;
CREATE TRIGGER billing_allocation_no_delete BEFORE DELETE ON payment_allocations
BEGIN SELECT RAISE(ABORT,'billing_allocation_immutable'); END;
CREATE TRIGGER billing_allocation_no_replace BEFORE INSERT ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=NEW.id OR (a.payment_id=NEW.payment_id AND a.invoice_id=NEW.invoice_id))
BEGIN SELECT RAISE(ABORT,'billing_allocation_immutable'); END;
