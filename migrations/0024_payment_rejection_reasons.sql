-- Q14 / 3A: UNAPPROVED DRAFT, provisional test-environment catalog; reviewed by ChatGPT only.
-- D1 keeps FK enforcement enabled. Rebuild child and parent in dependency order in one migration transaction.
-- Do not use PRAGMA foreign_keys=OFF, CASCADE, or relax constraints on the restored tables.
CREATE TABLE payment_rejection_reasons (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE CHECK (length(code) BETWEEN 1 AND 64 AND code GLOB '[a-z]*' AND code NOT GLOB '*[^a-z0-9_]*' AND code NOT LIKE '%\_\_%' ESCAPE '\' AND substr(code,-1)<>'_'),
  label TEXT NOT NULL CHECK (typeof(label)='text' AND length(trim(label)) BETWEEN 1 AND 120 AND instr(label,char(0))=0 AND length(label)<=120),
  active INTEGER NOT NULL DEFAULT 1 CHECK (typeof(active)='integer' AND active IN (0,1)),
  sort_order INTEGER NOT NULL CHECK (typeof(sort_order)='integer' AND sort_order BETWEEN 0 AND 9007199254740991),
  requires_note INTEGER NOT NULL DEFAULT 0 CHECK (typeof(requires_note)='integer' AND requires_note IN (0,1)),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  CHECK (code<>'other' OR requires_note=1)
);
CREATE INDEX idx_payment_rejection_reasons_active_order ON payment_rejection_reasons(active,sort_order,code);
-- Prevent INSERT OR REPLACE from changing a catalog identity even when recursive triggers are off.
CREATE TRIGGER billing_rejection_reason_no_replace BEFORE INSERT ON payment_rejection_reasons
WHEN EXISTS(SELECT 1 FROM payment_rejection_reasons WHERE id=NEW.id OR code=NEW.code)
BEGIN SELECT RAISE(ABORT,'billing_rejection_reason_append_only'); END;
CREATE TRIGGER billing_rejection_reason_no_delete BEFORE DELETE ON payment_rejection_reasons
BEGIN SELECT RAISE(ABORT,'billing_rejection_reason_append_only'); END;
CREATE TRIGGER billing_rejection_reason_identity_locked BEFORE UPDATE ON payment_rejection_reasons
WHEN NEW.id IS NOT OLD.id OR NEW.code IS NOT OLD.code OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at
BEGIN SELECT RAISE(ABORT,'billing_rejection_reason_append_only'); END;
-- Stable fictional seed IDs and timestamps; these are not approved production settings.
INSERT INTO payment_rejection_reasons(id,code,label,active,sort_order,requires_note,created_at,created_by,updated_at) VALUES
 ('01J00000000000000000000001','amount_mismatch','المبلغ غير مطابق',1,10,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000002','no_proof','لا يوجد إثبات دفع',1,20,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000003','wrong_account','حساب الاستلام غير صحيح',1,30,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000004','duplicate','عملية دفع مكررة',1,40,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000005','txn_not_received','العملية غير موجودة أو لم يتم استلامها',1,50,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000006','wrong_currency','العملة غير صحيحة',1,60,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000007','incomplete_data','بيانات الدفع غير مكتملة',1,70,0,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z'),
 ('01J00000000000000000000008','other','أخرى',1,80,1,'2026-01-01T00:00:00.000Z',NULL,'2026-01-01T00:00:00.000Z');

-- Staging copies exist only within this migration. DROP TABLE implicitly removes table-owned triggers.
CREATE TABLE billing_0024_requests_copy AS SELECT id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,confirmed_payment_id FROM payment_requests;
CREATE TABLE billing_0024_allocations_copy AS SELECT id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at FROM payment_request_allocations;
DROP TABLE payment_request_allocations;
DROP TABLE payment_requests;
CREATE TABLE payment_requests (
  id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL REFERENCES families(id),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  paid_at TEXT NOT NULL CHECK (length(paid_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',paid_at) IS paid_at),
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK (length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  request_hash TEXT NOT NULL CHECK (length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  txn_ref_hash TEXT CHECK (txn_ref_hash IS NULL OR (length(txn_ref_hash)=64 AND txn_ref_hash NOT GLOB '*[^0-9a-f]*')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','rejected')),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK (created_by GLOB 'user:?*' OR created_by GLOB 'service:?*'),
  updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  decided_by TEXT CHECK (decided_by IS NULL OR (decided_by GLOB 'user:?*' AND decided_by<>created_by)),
  decided_at TEXT CHECK (decided_at IS NULL OR (length(decided_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',decided_at) IS decided_at)),
  reason_code TEXT REFERENCES payment_rejection_reasons(code),
  reason_note TEXT CHECK (reason_note IS NULL OR (status='rejected' AND typeof(reason_note)='text' AND instr(reason_note,char(0))=0 AND length(reason_note) BETWEEN 1 AND 200)),
  confirmed_payment_id TEXT UNIQUE REFERENCES payments(id),
  UNIQUE(id,currency),
  CHECK ((status='pending' AND decided_by IS NULL AND decided_at IS NULL AND reason_code IS NULL AND confirmed_payment_id IS NULL)
      OR (status='rejected' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NOT NULL AND confirmed_payment_id IS NULL)
      OR (status='confirmed' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NULL AND confirmed_payment_id IS NOT NULL))
);
CREATE INDEX idx_payment_requests_family ON payment_requests(family_id,id);
CREATE INDEX idx_payment_requests_status ON payment_requests(status,id);
CREATE TABLE payment_request_allocations (
  id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  UNIQUE(request_id,invoice_id),
  FOREIGN KEY(request_id,currency) REFERENCES payment_requests(id,currency),
  FOREIGN KEY(invoice_id,currency) REFERENCES invoices(id,currency)
);
CREATE INDEX idx_request_allocations_invoice ON payment_request_allocations(invoice_id);
CREATE INDEX idx_payment_requests_reason ON payment_requests(reason_code);
-- Restore exact facts before installing insertion/decision guards; legacy rejected "other" has NULL note.
INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,confirmed_payment_id) SELECT id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,confirmed_payment_id FROM billing_0024_requests_copy;
INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at) SELECT id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at FROM billing_0024_allocations_copy;
DROP TABLE billing_0024_allocations_copy;
DROP TABLE billing_0024_requests_copy;

CREATE TRIGGER billing_request_insert_guard BEFORE INSERT ON payment_requests
WHEN NEW.status<>'pending' OR NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN
  SELECT RAISE(ABORT,'billing_request_unavailable: family_anonymized') WHERE EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND anonymized_at IS NOT NULL);
  SELECT RAISE(ABORT,'billing_request_unavailable: family_closed') WHERE EXISTS(SELECT 1 FROM families WHERE id=NEW.family_id AND (deleted_at IS NOT NULL OR merged_into_id IS NOT NULL));
  SELECT RAISE(ABORT,'billing_request_unavailable');
END;
CREATE TRIGGER billing_request_no_delete BEFORE DELETE ON payment_requests
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
CREATE TRIGGER billing_request_no_rewrite BEFORE UPDATE ON payment_requests
WHEN NOT (
  NEW.id IS OLD.id AND NEW.amount IS OLD.amount AND NEW.currency IS OLD.currency AND NEW.paid_at IS OLD.paid_at
  AND NEW.idempotency_key_hash IS OLD.idempotency_key_hash AND NEW.request_hash IS OLD.request_hash AND NEW.txn_ref_hash IS OLD.txn_ref_hash
  AND NEW.created_at IS OLD.created_at AND NEW.created_by IS OLD.created_by AND NEW.deleted_at IS OLD.deleted_at
  AND (NEW.family_id IS OLD.family_id OR (NEW.status IS OLD.status AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE a.id=NEW.family_id AND f.merged_into_id IS NULL AND f.deleted_at IS NULL
  )))
  AND (OLD.status='pending' OR (NEW.status IS OLD.status AND NEW.decided_by IS OLD.decided_by AND NEW.decided_at IS OLD.decided_at AND NEW.reason_code IS OLD.reason_code AND NEW.confirmed_payment_id IS OLD.confirmed_payment_id
    AND (NEW.reason_note IS OLD.reason_note OR (NEW.reason_note IS NULL AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT NEW.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE f.anonymized_at IS NOT NULL
  )))))
)
BEGIN
  SELECT RAISE(ABORT,'family_anonymized') WHERE NEW.reason_note IS NOT NULL AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT NEW.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE f.anonymized_at IS NOT NULL
  );
  SELECT RAISE(ABORT,'billing_request_append_only');
END;
-- Requests do not reserve invoice balances; only validate the requested allocation facts.
CREATE TRIGGER billing_request_allocation_guard BEFORE INSERT ON payment_request_allocations
WHEN NOT EXISTS(
  SELECT 1 FROM payment_requests r JOIN invoices i ON i.id=NEW.invoice_id AND i.family_id=r.family_id AND i.currency=r.currency
  JOIN families f ON f.id=r.family_id
  WHERE r.id=NEW.request_id AND r.currency=NEW.currency AND r.status='pending' AND r.created_by=NEW.created_by
    AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('open','partial')
    AND (SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=r.id)<10
    AND NEW.amount<=r.amount-COALESCE((SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=r.id),0)
)
BEGIN SELECT RAISE(ABORT,'billing_request_allocation_conflict'); END;
CREATE TRIGGER billing_request_allocation_no_update BEFORE UPDATE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
CREATE TRIGGER billing_request_allocation_no_delete BEFORE DELETE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
-- Confirmation must point to a matching live financial payment and the exact requested allocation set.
CREATE TRIGGER billing_request_confirm_guard BEFORE UPDATE OF status ON payment_requests
WHEN OLD.status='pending' AND NEW.status='confirmed' AND NOT EXISTS(
  SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id
  WHERE p.id=NEW.confirmed_payment_id AND p.family_id=NEW.family_id AND p.kind='payment' AND p.deleted_at IS NULL
    AND p.amount=NEW.amount AND p.currency=NEW.currency AND p.paid_at=NEW.paid_at AND p.created_by=NEW.decided_by
    AND p.idempotency_key_hash=NEW.idempotency_key_hash AND p.request_hash=NEW.request_hash AND p.txn_ref_hash IS NEW.txn_ref_hash
    AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND (SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=NEW.amount
    AND (SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=(SELECT COUNT(*) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM payment_request_allocations a WHERE a.request_id=NEW.id AND NOT EXISTS(
      SELECT 1 FROM payment_allocations b WHERE b.payment_id=p.id AND b.invoice_id=a.invoice_id AND b.currency=a.currency AND b.amount=a.amount AND b.deleted_at IS NULL
    ))
)
BEGIN SELECT RAISE(ABORT,'billing_request_confirmation_conflict'); END;

-- Only new decisions require a currently active reason and nonblank note where required.
-- Historical decisions remain valid after a catalog change, including legacy "other" without a note.
CREATE TRIGGER billing_request_reject_guard BEFORE UPDATE OF status ON payment_requests
WHEN OLD.status='pending' AND NEW.status='rejected' AND NOT EXISTS(
  SELECT 1 FROM payment_rejection_reasons r WHERE r.code=NEW.reason_code AND r.active=1 AND r.deleted_at IS NULL
    AND (r.requires_note=0 OR (NEW.reason_note IS NOT NULL AND length(trim(NEW.reason_note,char(9)||char(10)||char(13)||' '))>0))
)
BEGIN SELECT RAISE(ABORT,'billing_request_rejection_conflict'); END;
-- Block restoration or new free text on anonymized families, including merged ancestors.
CREATE TRIGGER billing_request_note_anonymized BEFORE UPDATE ON payment_requests
WHEN NEW.reason_note IS NOT NULL AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT NEW.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE f.anonymized_at IS NOT NULL
  )
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
