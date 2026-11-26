-- Pilot only. Refund policy unconfirmed, owner to confirm; reviewed by ChatGPT only.
-- Immutable one-use approvals; consumption is the UNIQUE approval_id on an append-only refund.
-- JSON allocations are a bounded atomic set, validated against original allocation rows on both inserts.
-- No existing financial rows or tables are modified. No gateway or invoice reopening.
CREATE TABLE refund_approvals (
  id TEXT PRIMARY KEY NOT NULL,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  reason_code TEXT NOT NULL CHECK(reason_code IN ('duplicate_payment','service_cancelled','other')),
  allocations_json TEXT NOT NULL CHECK(json_valid(allocations_json)),
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  requester_actor TEXT NOT NULL CHECK(requester_actor GLOB 'user:?*' AND requester_actor<>created_by)
);
CREATE TABLE refunds (
  id TEXT PRIMARY KEY NOT NULL,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  reason_code TEXT NOT NULL CHECK(reason_code IN ('duplicate_payment','service_cancelled','other')),
  allocations_json TEXT NOT NULL CHECK(json_valid(allocations_json)),
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  approval_id TEXT NOT NULL UNIQUE REFERENCES refund_approvals(id)
);
CREATE INDEX idx_refunds_payment ON refunds(payment_id);
CREATE TRIGGER billing_refund_approvals_no_update BEFORE UPDATE ON refund_approvals
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_approvals_no_delete BEFORE DELETE ON refund_approvals
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_approvals_no_replace BEFORE INSERT ON refund_approvals
WHEN EXISTS(SELECT 1 FROM refund_approvals r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_refunds_no_update BEFORE UPDATE ON refunds
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refunds_no_delete BEFORE DELETE ON refunds
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refunds_no_replace BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM refunds r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR r.approval_id=NEW.approval_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_refund_approval_guard BEFORE INSERT ON refund_approvals
WHEN NOT (EXISTS(SELECT 1 FROM settings WHERE key='finance.refunds_enabled' AND deleted_at IS NULL AND value_json='true') AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL) AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.requester_actor AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL) AND NEW.created_by<>NEW.requester_actor
  AND EXISTS(SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=NEW.payment_id AND p.kind='payment' AND p.currency=NEW.currency AND p.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND NEW.amount<=p.amount-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id),0)
    AND p.amount=(SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM payments legacy WHERE legacy.kind='refund' AND legacy.family_id IN (
      WITH RECURSIVE lineage(id) AS (SELECT p.family_id UNION SELECT f2.id FROM families f2 JOIN lineage l ON f2.merged_into_id=l.id) SELECT id FROM lineage
    ))) AND (CASE WHEN json_valid(NEW.allocations_json) THEN CASE WHEN json_type(NEW.allocations_json)='array' THEN
    json_array_length(NEW.allocations_json) BETWEEN 1 AND 50
    AND NOT EXISTS(SELECT 1 FROM json_each(NEW.allocations_json) j WHERE CASE WHEN j.type='object' THEN
      json_type(j.value,'$.allocation_id') IS NOT 'text' OR json_type(j.value,'$.amount') IS NOT 'integer'
      OR json_extract(j.value,'$.amount') NOT BETWEEN 1 AND 9007199254740991
      OR (SELECT COUNT(*) FROM json_each(j.value))<>2
      OR NOT EXISTS(SELECT 1 FROM payment_allocations a JOIN payments p ON p.id=a.payment_id JOIN invoices i ON i.id=a.invoice_id
        WHERE a.id=json_extract(j.value,'$.allocation_id') AND a.payment_id=NEW.payment_id AND a.currency=NEW.currency AND a.deleted_at IS NULL
          AND i.family_id=p.family_id AND i.currency=a.currency AND i.deleted_at IS NULL
          AND json_extract(j.value,'$.amount')<=a.amount-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds r,json_each(r.allocations_json) x WHERE r.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id),0))
      ELSE 1 END)
    AND (SELECT COUNT(DISTINCT json_extract(j.value,'$.allocation_id')) FROM json_each(NEW.allocations_json) j)=json_array_length(NEW.allocations_json)
    AND (SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(NEW.allocations_json) j)=NEW.amount
    ELSE 0 END ELSE 0 END))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_refund_insert_guard BEFORE INSERT ON refunds
WHEN NOT (EXISTS(SELECT 1 FROM settings WHERE key='finance.refunds_enabled' AND deleted_at IS NULL AND value_json='true') AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL)
  AND EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=NEW.approval_id AND a.requester_actor=NEW.created_by AND a.created_by<>NEW.created_by AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=a.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL)
    AND a.payment_id=NEW.payment_id AND a.amount=NEW.amount AND a.currency=NEW.currency AND a.reason_code=NEW.reason_code
    AND a.allocations_json=NEW.allocations_json AND a.idempotency_key_hash=NEW.idempotency_key_hash AND a.created_at<=NEW.created_at)
  AND EXISTS(SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=NEW.payment_id AND p.kind='payment' AND p.currency=NEW.currency AND p.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND NEW.amount<=p.amount-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id),0)
    AND p.amount=(SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM payments legacy WHERE legacy.kind='refund' AND legacy.family_id IN (
      WITH RECURSIVE lineage(id) AS (SELECT p.family_id UNION SELECT f2.id FROM families f2 JOIN lineage l ON f2.merged_into_id=l.id) SELECT id FROM lineage
    ))) AND (CASE WHEN json_valid(NEW.allocations_json) THEN CASE WHEN json_type(NEW.allocations_json)='array' THEN
    json_array_length(NEW.allocations_json) BETWEEN 1 AND 50
    AND NOT EXISTS(SELECT 1 FROM json_each(NEW.allocations_json) j WHERE CASE WHEN j.type='object' THEN
      json_type(j.value,'$.allocation_id') IS NOT 'text' OR json_type(j.value,'$.amount') IS NOT 'integer'
      OR json_extract(j.value,'$.amount') NOT BETWEEN 1 AND 9007199254740991
      OR (SELECT COUNT(*) FROM json_each(j.value))<>2
      OR NOT EXISTS(SELECT 1 FROM payment_allocations a JOIN payments p ON p.id=a.payment_id JOIN invoices i ON i.id=a.invoice_id
        WHERE a.id=json_extract(j.value,'$.allocation_id') AND a.payment_id=NEW.payment_id AND a.currency=NEW.currency AND a.deleted_at IS NULL
          AND i.family_id=p.family_id AND i.currency=a.currency AND i.deleted_at IS NULL
          AND json_extract(j.value,'$.amount')<=a.amount-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds r,json_each(r.allocations_json) x WHERE r.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id),0))
      ELSE 1 END)
    AND (SELECT COUNT(DISTINCT json_extract(j.value,'$.allocation_id')) FROM json_each(NEW.allocations_json) j)=json_array_length(NEW.allocations_json)
    AND (SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(NEW.allocations_json) j)=NEW.amount
    ELSE 0 END ELSE 0 END))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
