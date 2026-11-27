-- AUD-004: receipt replay uses the recorded snapshot, not today's invoice status.
-- Forward-only; historical snapshot values remain untouched. Other fields retain existing guards.
CREATE TRIGGER billing_allocation_snapshot_immutable BEFORE UPDATE ON payment_allocations
WHEN NEW.invoice_status_after IS NOT OLD.invoice_status_after
BEGIN SELECT RAISE(ABORT,'billing_allocation_immutable'); END;
