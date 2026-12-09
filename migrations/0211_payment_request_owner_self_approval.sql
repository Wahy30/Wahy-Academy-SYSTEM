-- ٠٢١١ (٩ ديسمبر ٢٠٢٦، قرار المالك): المالك يوافق على طلب الدفع اللي هو عمله — «موافقة ذاتية» بتتسجل باسمه ووقته.
-- ملاحظة الترقيم: الرقم ٠٢٠٨ كان محجوز لـPR #179 (كود موافقة الاسترداد)، و٠٢٠٩/٠٢١٠ محجوزين للـspan والـretention — فالميجريشن دي أخدت ٠٢١١. الترقيم مش متسلسل بالتاريخ عمدًا.
-- القيد القديم decided_by<>created_by كان في تعريف الجدول نفسه (٠٠٢٣/٠٠٢٤) ومش ينفع يتشال من غير إعادة بناء الجدول.
-- إعادة البناء بنفس نمط ٠٠٢٤: نسخ مؤقتة، حذف الابن ثم الأب، إنشاء الجدولين من تعريفهم الحالي (بعد ٠٠٦٥)، استرجاع الصفوف، ثم الفهارس والحوارس.
-- التعريف هنا مولَّد من المخطط الفعلي بعد تطبيق كل الميجريشنات حتى ٠٢٠٧ — الفرق الوحيد: شيل «AND decided_by<>created_by».
-- الحارس البديل في الآخر (billing_request_self_decision_guard): أي قرار على طلب اتعمل بنفس الشخص مرفوض إلا لو هو مالك.
CREATE TABLE billing_0211_requests_copy AS SELECT id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,reason_note,confirmed_payment_id,superseded_payment_id FROM payment_requests;
CREATE TABLE billing_0211_allocations_copy AS SELECT id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at FROM payment_request_allocations;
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
  decided_by TEXT CHECK (decided_by IS NULL OR (decided_by GLOB 'user:?*')),
  decided_at TEXT CHECK (decided_at IS NULL OR (length(decided_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',decided_at) IS decided_at)),
  reason_code TEXT REFERENCES payment_rejection_reasons(code),
  reason_note TEXT CHECK (reason_note IS NULL OR (status='rejected' AND typeof(reason_note)='text' AND instr(reason_note,char(0))=0 AND length(reason_note) BETWEEN 1 AND 200)),
  confirmed_payment_id TEXT UNIQUE REFERENCES payments(id), superseded_payment_id TEXT REFERENCES payments(id),
  UNIQUE(id,currency),
  CHECK ((status='pending' AND decided_by IS NULL AND decided_at IS NULL AND reason_code IS NULL AND confirmed_payment_id IS NULL)
      OR (status='rejected' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NOT NULL AND confirmed_payment_id IS NULL)
      OR (status='confirmed' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reason_code IS NULL AND confirmed_payment_id IS NOT NULL))
);
CREATE TABLE payment_request_allocations (
  id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT CHECK (deleted_at IS NULL),
  UNIQUE(request_id,invoice_id),
  FOREIGN KEY(request_id,currency) REFERENCES payment_requests(id,currency),
  FOREIGN KEY(invoice_id,currency) REFERENCES invoices(id,currency)
);
INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,reason_note,confirmed_payment_id,superseded_payment_id) SELECT id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at,deleted_at,decided_by,decided_at,reason_code,reason_note,confirmed_payment_id,superseded_payment_id FROM billing_0211_requests_copy;
INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at) SELECT id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at,deleted_at FROM billing_0211_allocations_copy;
DROP TABLE billing_0211_allocations_copy;
DROP TABLE billing_0211_requests_copy;
CREATE INDEX idx_payment_requests_family ON payment_requests(family_id,id);
CREATE INDEX idx_payment_requests_status ON payment_requests(status,id);
CREATE INDEX idx_request_allocations_invoice ON payment_request_allocations(invoice_id);
CREATE INDEX idx_payment_requests_reason ON payment_requests(reason_code);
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
CREATE TRIGGER billing_request_allocation_no_update BEFORE UPDATE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
CREATE TRIGGER billing_request_allocation_no_delete BEFORE DELETE ON payment_request_allocations
BEGIN SELECT RAISE(ABORT,'billing_request_append_only'); END;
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
CREATE TRIGGER billing_request_reject_guard BEFORE UPDATE OF status ON payment_requests
WHEN OLD.status='pending' AND NEW.status='rejected' AND NOT EXISTS(
  SELECT 1 FROM payment_rejection_reasons r WHERE r.code=NEW.reason_code AND r.active=1 AND r.deleted_at IS NULL
    AND (r.requires_note=0 OR (NEW.reason_note IS NOT NULL AND length(trim(NEW.reason_note,char(9)||char(10)||char(13)||' '))>0))
)
BEGIN SELECT RAISE(ABORT,'billing_request_rejection_conflict'); END;
CREATE TRIGGER billing_request_note_anonymized BEFORE UPDATE ON payment_requests
WHEN NEW.reason_note IS NOT NULL AND EXISTS(
    WITH RECURSIVE ancestors(id) AS (SELECT OLD.family_id UNION SELECT NEW.family_id UNION SELECT f.merged_into_id FROM families f JOIN ancestors a ON f.id=a.id WHERE f.merged_into_id IS NOT NULL)
    SELECT 1 FROM ancestors a JOIN families f ON f.id=a.id WHERE f.anonymized_at IS NOT NULL
  )
BEGIN SELECT RAISE(ABORT,'family_anonymized'); END;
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
CREATE UNIQUE INDEX idx_payment_requests_txn_ref_unique ON payment_requests(txn_ref_hash) WHERE txn_ref_hash IS NOT NULL;
CREATE INDEX idx_payment_requests_duplicate_check ON payment_requests(family_id,currency,amount,created_at) WHERE status='pending' AND deleted_at IS NULL;
CREATE TRIGGER billing_request_supersede_insert_guard BEFORE INSERT ON payment_requests
WHEN NEW.superseded_payment_id IS NOT NULL OR EXISTS(SELECT 1 FROM payment_requests r WHERE r.superseded_payment_id IS NOT NULL AND (r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR r.txn_ref_hash=NEW.txn_ref_hash))
BEGIN SELECT RAISE(ABORT,'billing_request_supersede_conflict'); END;
CREATE TRIGGER billing_request_supersede_guard BEFORE UPDATE OF superseded_payment_id ON payment_requests
WHEN NEW.superseded_payment_id IS NOT OLD.superseded_payment_id AND NOT (
 OLD.status='pending' AND OLD.superseded_payment_id IS NULL AND NEW.status='rejected' AND NEW.reason_code='duplicate'
 AND NEW.superseded_payment_id IS NOT NULL AND NEW.reason_note IS ('superseded by payment '||NEW.superseded_payment_id)
 AND EXISTS(SELECT 1 FROM payments p WHERE p.id=NEW.superseded_payment_id AND p.kind='payment' AND p.deleted_at IS NULL
 AND p.family_id=NEW.family_id AND p.amount=NEW.amount AND p.currency=NEW.currency AND p.created_by=NEW.decided_by
 AND p.created_at=NEW.decided_at
 AND (SELECT COUNT(*) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)=(SELECT COUNT(*) FROM payment_request_allocations a WHERE a.request_id=NEW.id)
 AND (SELECT SUM(a.amount) FROM payment_request_allocations a WHERE a.request_id=NEW.id)=NEW.amount
 AND NOT EXISTS(SELECT 1 FROM payment_request_allocations a WHERE a.request_id=NEW.id AND NOT EXISTS(SELECT 1 FROM payment_allocations b WHERE b.payment_id=p.id AND b.invoice_id=a.invoice_id AND b.amount=a.amount AND b.currency=a.currency AND b.deleted_at IS NULL)))
)
BEGIN SELECT RAISE(ABORT,'billing_request_supersede_conflict'); END;
CREATE TRIGGER billing_payment_requests_no_replace BEFORE INSERT ON payment_requests
WHEN EXISTS(SELECT 1 FROM payment_requests x WHERE x.id=NEW.id OR x.idempotency_key_hash=NEW.idempotency_key_hash OR (NEW.confirmed_payment_id IS NOT NULL AND x.confirmed_payment_id=NEW.confirmed_payment_id) OR (NEW.txn_ref_hash IS NOT NULL AND x.txn_ref_hash=NEW.txn_ref_hash))
BEGIN SELECT RAISE(ABORT,'billing_payment_request_immutable'); END;
CREATE TRIGGER billing_request_self_decision_guard BEFORE UPDATE OF status ON payment_requests
WHEN OLD.status='pending' AND NEW.status<>'pending' AND NEW.decided_by IS OLD.created_by
  AND NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.decided_by AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_request_self_decision_not_owner'); END;
