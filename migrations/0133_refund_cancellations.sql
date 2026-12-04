-- QA-I18 (رِلي المنسق 3:51:27 م، خطة متقبولة 4:14:31 م، إعادة عمل إضافية بحكم دوت رِلي 4:49:33 م): إلغاء مرتجع مسجل — نفس نمط إبطال الفاتورة: قيد عكسي مش مسح.
-- التصميم إضافي بالكامل: مفيش إسقاط أو إعادة بناء لأي جدول مُشار إليه (credit_ledger وغيره) عشان القواعد اللي فيها بيانات تفضل سليمة. استرجاع الرصيد بقى في جدول مستقل credit_lot_restores بدل صف موجب في credit_ledger.
-- الهيكل: صف إلغاء (intent) + إيصال إتمام بيربط المالك والقيد العكسي المرحّل وحركة الاسترجاع — والعروض بتستثني الملغي بس بعد اكتمال الإيصال.
CREATE TABLE credit_lot_restores (
  id TEXT PRIMARY KEY NOT NULL,
  refund_id TEXT UNIQUE NOT NULL REFERENCES refunds(id),
  lot_id TEXT NOT NULL REFERENCES credit_ledger(id),
  amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE TRIGGER billing_lot_restore_no_update BEFORE UPDATE ON credit_lot_restores
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_lot_restore_no_delete BEFORE DELETE ON credit_lot_restores
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_lot_restore_no_replace BEFORE INSERT ON credit_lot_restores
WHEN EXISTS(SELECT 1 FROM credit_lot_restores x WHERE x.id=NEW.id OR x.refund_id=NEW.refund_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_lot_restore_actor BEFORE INSERT ON credit_lot_restores
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- الاسترجاع يشترط النية والإيصال المكتمل بنفس الفاعل (ومنه القيد العكسي المرحّل والمالك النشط) + تطابق المرتجع.
CREATE TRIGGER billing_lot_restore_source BEFORE INSERT ON credit_lot_restores
WHEN NOT EXISTS(SELECT 1 FROM refunds r JOIN refund_cancellations c ON c.refund_id=r.id JOIN refund_cancellation_receipts x ON x.refund_id=r.id WHERE r.id=NEW.refund_id AND r.credit_lot_id=NEW.lot_id AND r.amount=NEW.amount AND r.currency=NEW.currency AND c.cancelled_by=NEW.created_by AND x.created_by=NEW.created_by)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- صف الإلغاء (نية المالك): append-only، والإكمال بيتسجل في الإيصال.
CREATE TABLE refund_cancellations (
  refund_id TEXT PRIMARY KEY NOT NULL REFERENCES refunds(id),
  reason TEXT NOT NULL CHECK(typeof(reason)='text' AND length(reason) BETWEEN 3 AND 200),
  cancelled_by TEXT NOT NULL,
  cancelled_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TRIGGER billing_refund_cancellation_no_update BEFORE UPDATE ON refund_cancellations
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_cancellation_no_delete BEFORE DELETE ON refund_cancellations
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_cancellation_no_replace BEFORE INSERT ON refund_cancellations
WHEN EXISTS(SELECT 1 FROM refund_cancellations x WHERE x.refund_id=NEW.refund_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
-- الإلغاء للمالك فقط (زي إبطال الفاتورة)، زي ما الخدمة بتقفل.
CREATE TRIGGER billing_refund_cancellation_owner BEFORE INSERT ON refund_cancellations
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.cancelled_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- إيصال الإتمام: بيربط المالك والقيد العكسي المرحّل وحركة الاسترجاع. المرتجع ما يتعتبرش ملغي إلا بيه.
CREATE TABLE refund_cancellation_receipts (
  refund_id TEXT PRIMARY KEY NOT NULL REFERENCES refund_cancellations(refund_id),
  journal_id TEXT NOT NULL REFERENCES journal_entries(id),
  completed_by TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TRIGGER billing_refund_receipt_no_update BEFORE UPDATE ON refund_cancellation_receipts
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_receipt_no_delete BEFORE DELETE ON refund_cancellation_receipts
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_receipt_no_replace BEFORE INSERT ON refund_cancellation_receipts
WHEN EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=NEW.refund_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
-- القيد لازم يبقى قيد عكسي منشور لقيد المرتجع نفسه، وعمله نفس مالك الإلغاء.
CREATE TRIGGER billing_refund_receipt_journal BEFORE INSERT ON refund_cancellation_receipts
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.id=NEW.journal_id AND j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund' AND o.source_id=NEW.refund_id AND j.created_by=NEW.completed_by)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- المكمّل هو مالك صف الإلغاء نفسه.
CREATE TRIGGER billing_refund_receipt_actor BEFORE INSERT ON refund_cancellation_receipts
WHEN NOT EXISTS(SELECT 1 FROM refund_cancellations c JOIN users u ON 'user:'||u.id=c.cancelled_by WHERE c.refund_id=NEW.refund_id AND c.cancelled_by=NEW.completed_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- الاسترجاع بيتكتب بعد الإيصال وبيشترطه (الحراس تحت) — كده مفيش استرجاع بيزوّد الرصيد من غير إيصال مكتمل.
-- حارس 0038:221 بيسمح بعكس قيد المرتجع الرصيدي بس أثناء إلغاء معلّق (صف موجود بلا إيصال) وبنفس فاعل الإلغاء.
DROP TRIGGER billing_credit_application_no_generic_reverse;
CREATE TRIGGER billing_credit_application_no_generic_reverse BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND (j.source_type IN ('credit_note','credit_application','payment_reversal') OR (j.source_type='payment' AND EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)) OR (j.source_type='refund' AND EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id AND r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM refund_cancellations c WHERE c.refund_id=r.id AND c.cancelled_by=NEW.created_by AND c.created_at=NEW.created_at AND EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=c.cancelled_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner') AND NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=c.refund_id))))))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
-- أرصدة اللوتات بتعدّ الاسترجاعات.
DROP VIEW credit_balance_lots;
CREATE VIEW credit_balance_lots AS
SELECT l.id,l.source_type,l.source_id,i.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)+COALESCE((SELECT SUM(z.amount) FROM credit_lot_restores z WHERE z.lot_id=l.id AND EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=z.refund_id)),0)) AS balance
FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed'
WHERE l.source_type='credit_note' AND l.origin_id IS NULL
UNION ALL SELECT l.id,l.source_type,l.source_id,p.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)+COALESCE((SELECT SUM(z.amount) FROM credit_lot_restores z WHERE z.lot_id=l.id AND EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=z.refund_id)),0)) AS balance
FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id JOIN payments p ON p.id=r.payment_id
WHERE l.source_type='payment_reversal' AND l.origin_id IS NULL;
DROP TRIGGER billing_credit_consumption_origin;
CREATE TRIGGER billing_credit_consumption_origin BEFORE INSERT ON credit_ledger
WHEN NEW.source_type IN ('credit_application','refund') AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.origin_id AND l.origin_id IS NULL AND l.currency=NEW.currency AND NEW.amount<0 AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)+COALESCE((SELECT SUM(z.amount) FROM credit_lot_restores z WHERE z.lot_id=l.id AND EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=z.refund_id)),0))>=-NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_credit_refund_approvals_balance;
CREATE TRIGGER billing_credit_refund_approvals_balance BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.credit_lot_id AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)+COALESCE((SELECT SUM(z.amount) FROM credit_lot_restores z WHERE z.lot_id=l.id AND EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=z.refund_id)),0)-COALESCE((SELECT SUM(a.amount) FROM refund_approvals a WHERE a.credit_lot_id=l.id AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)),0))>=NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- مشاكل مطابقة الإلغاء: أي أثر ناقص الإتمام يظهر هنا ويمنع إقفال الشهر (قفل الشهر بيقرأ العروض دي).
DROP VIEW IF EXISTS refund_cancellation_issues;
CREATE VIEW refund_cancellation_issues AS
SELECT 'refund_cancellation' AS source_type,c.refund_id AS source_id,'cancellation_without_receipt' AS issue FROM refund_cancellations c WHERE NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=c.refund_id)
UNION ALL
SELECT 'refund_cancellation',x.refund_id,'receipt_without_restore' FROM refund_cancellation_receipts x JOIN refunds r ON r.id=x.refund_id WHERE r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=x.refund_id)
UNION ALL
SELECT 'refund_cancellation',z.refund_id,'restore_without_receipt' FROM credit_lot_restores z WHERE NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=z.refund_id);
-- قفل الشهر يتمنع بأي إلغاء ناقص، زي كل عروض المطابقة (قفل خام على مستوى القاعدة حتى لو اتجاوز مسار الخدمة).
CREATE TRIGGER ledger_period_refund_cancellation_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM refund_cancellation_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
-- المرتجع المكتمل إلغاؤه مش التزام: يتشال من عرض الحقائق (ومنها المشاكل وقفل الشهر)، ومجاميع التغطية بدونه. الإخفاء بالإيصال مش بمجرد صف الإلغاء.
DROP VIEW ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_refund_facts AS
SELECT r.id AS source_id,r.currency,r.created_at AS instant,r.amount,r.amount AS gross,0 AS discount,
 CASE
 WHEN (length(r.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(r.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (r.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(r.created_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at) IS r.created_at) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM ledger_legacy_payment_facts p WHERE p.source_id=r.payment_id AND p.valid=1 AND p.currency=r.currency
 AND p.amount>=(SELECT SUM(rr.amount) FROM refunds rr WHERE rr.payment_id=r.payment_id AND NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts c WHERE c.refund_id=rr.id)))) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=r.approval_id AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.amount=r.amount
 AND a.allocations_json=r.allocations_json AND a.idempotency_key_hash=r.idempotency_key_hash AND a.reason_code=r.reason_code AND a.requester_actor=r.created_by AND a.created_by<>r.created_by AND a.credit_lot_id IS r.credit_lot_id)) IS NOT TRUE THEN 0
 WHEN (json_type(r.allocations_json)='array') IS NOT TRUE THEN 0
 WHEN (json_array_length(r.allocations_json) BETWEEN 1 AND 50) IS NOT TRUE THEN 0
 WHEN (r.amount=(SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(r.allocations_json) j)) IS NOT TRUE THEN 0
 WHEN ((SELECT COUNT(DISTINCT CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END) FROM json_each(r.allocations_json) j)=json_array_length(r.allocations_json)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM json_each(r.allocations_json) j WHERE json_type(j.value,'$.amount') IS NOT 'integer' OR json_extract(j.value,'$.amount')<=0
 OR NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.deleted_at IS NULL
 AND a.amount>=(SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds rr,json_each(rr.allocations_json) x WHERE rr.payment_id=r.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts c WHERE c.refund_id=rr.id))))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_reversals x WHERE x.payment_id=r.payment_id))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=r.id AND l.origin_id=r.credit_lot_id AND l.amount=-r.amount AND l.currency=r.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM refunds r
WHERE NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts c WHERE c.refund_id=r.id);;
-- عرض مشاكل دفتر الرصيد بيرجع لتعريفه الأصلي (مفيش صفوف credit_ledger جديدة خالص في التصميم ده).
DROP VIEW ledger_credit_ledger_issues;
CREATE VIEW ledger_credit_ledger_issues AS
SELECT 'credit_ledger' AS source_type,l.id AS source_id,'invalid_source' AS issue FROM credit_ledger l
WHERE CASE l.source_type
 WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=l.source_id)
 WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=l.source_id AND a.origin_id=l.origin_id AND a.amount=-l.amount AND a.currency=l.currency)
 WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=l.source_id AND r.credit_lot_id=l.origin_id AND r.amount=-l.amount AND r.currency=l.currency)
 ELSE 0 END;
