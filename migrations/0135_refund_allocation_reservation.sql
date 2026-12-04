-- دوت round62 بند 1 (رِلي المنسق 4:34:10 م، والتنفيذ بعد إلغاء المرتجع 4:41:50 م): الحجز بقى على مستوى تخصيص الفاتورة مش على الدفعة كلها — الموافقات المعلقة (غير منفذة وغير ملغاة) بتتحسب من غطاء التخصيص، فمستحيل موافقتين 500 على تخصيص 600 يعدوا مع بعض. والمرتجع الملغي (0133) بيفرّج الغطاء على مستوى الدفعة والتخصيص مع بعض.
DROP TRIGGER billing_refund_approval_guard;
CREATE TRIGGER billing_refund_approval_guard BEFORE INSERT ON refund_approvals
WHEN NOT (EXISTS(SELECT 1 FROM settings WHERE key='finance.refunds_enabled' AND deleted_at IS NULL AND value_json='true') AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL) AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.requester_actor AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL) AND NEW.created_by<>NEW.requester_actor
  AND EXISTS(SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=NEW.payment_id AND p.kind='payment' AND p.currency=NEW.currency AND p.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND NEW.amount<=p.amount-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores rz WHERE rz.refund_id=r.id)))),0)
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
          AND json_extract(j.value,'$.amount')<=a.amount-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds r,json_each(r.allocations_json) x WHERE r.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores rz WHERE rz.refund_id=r.id)))),0)-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refund_approvals pa,json_each(pa.allocations_json) x WHERE pa.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND NOT EXISTS(SELECT 1 FROM refunds rr WHERE rr.approval_id=pa.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations pc WHERE pc.approval_id=pa.id)),0))
      ELSE 1 END)
    AND (SELECT COUNT(DISTINCT json_extract(j.value,'$.allocation_id')) FROM json_each(NEW.allocations_json) j)=json_array_length(NEW.allocations_json)
    AND (SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(NEW.allocations_json) j)=NEW.amount
    ELSE 0 END ELSE 0 END))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_refund_insert_guard;
CREATE TRIGGER billing_refund_insert_guard BEFORE INSERT ON refunds
WHEN NOT (EXISTS(SELECT 1 FROM settings WHERE key='finance.refunds_enabled' AND deleted_at IS NULL AND value_json='true') AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL)
  AND EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=NEW.approval_id AND a.requester_actor=NEW.created_by AND a.created_by<>NEW.created_by AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=a.created_by AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL)
    AND a.payment_id=NEW.payment_id AND a.amount=NEW.amount AND a.currency=NEW.currency AND a.reason_code=NEW.reason_code
    AND a.allocations_json=NEW.allocations_json AND a.idempotency_key_hash=NEW.idempotency_key_hash AND a.created_at<=NEW.created_at)
  AND EXISTS(SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=NEW.payment_id AND p.kind='payment' AND p.currency=NEW.currency AND p.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL
    AND NEW.amount<=p.amount-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores rz WHERE rz.refund_id=r.id)))),0)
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
          AND json_extract(j.value,'$.amount')<=a.amount-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds r,json_each(r.allocations_json) x WHERE r.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores rz WHERE rz.refund_id=r.id)))),0)-COALESCE((SELECT SUM(json_extract(x.value,'$.amount')) FROM refund_approvals pa,json_each(pa.allocations_json) x WHERE pa.payment_id=NEW.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND pa.id<>NEW.approval_id AND NOT EXISTS(SELECT 1 FROM refunds rr WHERE rr.approval_id=pa.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations pc WHERE pc.approval_id=pa.id)),0))
      ELSE 1 END)
    AND (SELECT COUNT(DISTINCT json_extract(j.value,'$.allocation_id')) FROM json_each(NEW.allocations_json) j)=json_array_length(NEW.allocations_json)
    AND (SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(NEW.allocations_json) j)=NEW.amount
    ELSE 0 END ELSE 0 END))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
