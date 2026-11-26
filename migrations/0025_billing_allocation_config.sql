-- 3D1: replace only the request allocation trigger; all other 0024 conditions remain identical.
-- Match registry integer semantics (including JSON 10.0/1e1); guard malformed JSON before extraction.
-- Missing, deleted or invalid values use 10; the fixed maximum is 50.
DROP TRIGGER billing_request_allocation_guard;
CREATE TRIGGER billing_request_allocation_guard BEFORE INSERT ON payment_request_allocations
WHEN NOT EXISTS(
  SELECT 1 FROM payment_requests r JOIN invoices i ON i.id=NEW.invoice_id AND i.family_id=r.family_id AND i.currency=r.currency
  JOIN families f ON f.id=r.family_id
  WHERE r.id=NEW.request_id AND r.currency=NEW.currency AND r.status='pending' AND r.created_by=NEW.created_by
    AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('open','partial')
    AND (SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=r.id)<COALESCE((
      SELECT CASE WHEN json_valid(value_json) THEN
        CASE WHEN json_type(value_json) IN ('integer','real')
          AND json_extract(value_json,'$') BETWEEN 1 AND 50
          AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER)
          THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE 10 END
        ELSE 10 END
      FROM settings WHERE key='finance.max_allocations' AND deleted_at IS NULL
    ),10)
    AND NEW.amount<=r.amount-COALESCE((SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=r.id),0)
)
BEGIN SELECT RAISE(ABORT,'billing_request_allocation_conflict'); END;
