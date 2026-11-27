-- Finance routes pilot. Unconfirmed, owner to confirm; fictional data only.
-- I05: no_replace guard for 0063 invoice_draft_requests (same pattern as 0034: a second row for the same key or draft aborts).
CREATE TRIGGER billing_draft_requests_no_replace BEFORE INSERT ON invoice_draft_requests
WHEN EXISTS(SELECT 1 FROM invoice_draft_requests r WHERE r.key_hash=NEW.key_hash OR r.draft_id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
