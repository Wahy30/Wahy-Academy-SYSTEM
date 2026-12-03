-- QA-I18 (رِلي المنسق 3:51:27 م، والخطة متقبولة 4:14:31 م): إلغاء مرتجع مسجل — نفس نمط إبطال الفاتورة: قيد عكسي مش مسح.
-- refunds append-only ومفيهاش deleted_at، فالإلغاء صف في جدول مستقل + قيد عكسي، والعروض اللي بتوّلي على refunds بتستثني الملغي عشان القفل ما يتعطلش بمرتجع متعكس.
CREATE TABLE refund_cancellations (
  refund_id TEXT PRIMARY KEY NOT NULL REFERENCES refunds(id),
  reason TEXT NOT NULL CHECK(typeof(reason)='text' AND length(reason) BETWEEN 3 AND 200),
  journal_id TEXT REFERENCES journal_entries(id),
  cancelled_by TEXT NOT NULL,
  cancelled_at TEXT NOT NULL
);
-- التعديل الوحيد المسموح: ملء journal_id بعد ما القيد العكسي يتعمل (حارس 0038:221 بيسمح بالعكس بس لما يكون صف الإلغاء موجود، فالصف بينزل الأول).
CREATE TRIGGER billing_refund_cancellation_no_update BEFORE UPDATE ON refund_cancellations
WHEN NOT (OLD.journal_id IS NULL AND NEW.journal_id IS NOT NULL AND NEW.refund_id IS OLD.refund_id AND NEW.reason IS OLD.reason AND NEW.cancelled_by IS OLD.cancelled_by AND NEW.cancelled_at IS OLD.cancelled_at)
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
-- القيد المسجل لازم يبقى قيد عكسي منشور لقيد المرتجع نفسه (عند الإدخال وعند ملء journal_id).
CREATE TRIGGER billing_refund_cancellation_journal BEFORE INSERT ON refund_cancellations
WHEN NEW.journal_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.id=NEW.journal_id AND j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund' AND o.source_id=NEW.refund_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_refund_cancellation_journal_fill BEFORE UPDATE ON refund_cancellations
WHEN NEW.journal_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.id=NEW.journal_id AND j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund' AND o.source_id=NEW.refund_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- حارس 0038:221 كان بيمنع العكس العام لقيد مرتجع رصيدي (لأن الرصيد محتاج يتعامل). الإلغاء هو المسار اللي بيعمل العكسين مع بعض، فبيتستثنى لما يكون صف الإلغاء موجود.
DROP TRIGGER billing_credit_application_no_generic_reverse;
CREATE TRIGGER billing_credit_application_no_generic_reverse BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND (j.source_type IN ('credit_note','credit_application','payment_reversal') OR (j.source_type='payment' AND EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)) OR (j.source_type='refund' AND EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id AND r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM refund_cancellations c WHERE c.refund_id=r.id)))))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
-- جدول credit_ledger متقفل بـ CHECK من 0037: أنواع المصادر محصورة وأي صف مربوط بأصل لازم يبقى سالب، واسترجاع رصيد اللوت عند الإلغاء محتاج صف موجب بنوع جديد. إعادة بناء بنفس الأعمدة والبيانات والفهارس والحمايات، والفتحة الوحيدة الجديدة: صف موجب بنوع refund_cancellation مربوط بأصل. الـ PRAGMA بيأجّل فحص الـ FKs لآخر الترانزاكشن عشان الجداول اللي بتشاور على credit_ledger ما تعطلش النسخ والتبديل.
-- تسمية الجدول الجديد باسم القديم بتفحص كل العروض والحمايات اللي بتشاور عليه، فبتنزل الأول وترجع بعد التبديل بنفس نصوصها.
DROP TRIGGER IF EXISTS billing_credit_application_consumption;
DROP TRIGGER IF EXISTS billing_credit_application_consumption_count;
DROP TRIGGER IF EXISTS billing_credit_application_family;
DROP TRIGGER IF EXISTS billing_credit_history_lot;
DROP TRIGGER IF EXISTS billing_credit_refund_approvals_balance;
DROP TRIGGER IF EXISTS billing_credit_refund_approvals_lot;
DROP TRIGGER IF EXISTS billing_credit_refund_approvals_reversed;
DROP TRIGGER IF EXISTS billing_credit_refunds_consumption;
DROP TRIGGER IF EXISTS billing_credit_refunds_consumption_count;
DROP TRIGGER IF EXISTS billing_credit_refunds_lot;
DROP TRIGGER IF EXISTS billing_credit_refunds_reversed;
DROP TRIGGER IF EXISTS billing_payment_reversal_receipt_cash;
DROP TRIGGER IF EXISTS billing_payment_reversal_receipt_credit;
DROP VIEW IF EXISTS credit_balance_lots;
DROP VIEW IF EXISTS ledger_credit_application_issues;
DROP VIEW IF EXISTS ledger_credit_ledger_issues;
DROP VIEW IF EXISTS ledger_credit_note_issues;
DROP VIEW IF EXISTS ledger_legacy_documents;
DROP VIEW IF EXISTS ledger_legacy_expected_lines;
DROP VIEW IF EXISTS ledger_legacy_issues;
DROP VIEW IF EXISTS ledger_legacy_refund_expected_lines;
DROP VIEW IF EXISTS ledger_legacy_refund_facts;
DROP VIEW IF EXISTS ledger_legacy_refund_issues;
DROP TRIGGER IF EXISTS ledger_period_actions_reconciled;
DROP TRIGGER IF EXISTS ledger_period_credit_application_reconciled;
DROP TRIGGER IF EXISTS ledger_period_credit_ledger_reconciled;
DROP TRIGGER IF EXISTS ledger_period_credit_note_reconciled;
PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE credit_ledger_0133 (
 id TEXT PRIMARY KEY NOT NULL,
 source_type TEXT NOT NULL CHECK(source_type IN ('credit_note','payment_reversal','credit_application','refund','refund_cancellation')),
 source_id TEXT NOT NULL, origin_id TEXT REFERENCES credit_ledger_0133(id),
 currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN -9007199254740991 AND 9007199254740991 AND amount<>0),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 CHECK((origin_id IS NULL AND amount>0) OR (origin_id IS NOT NULL AND amount<0) OR (source_type='refund_cancellation' AND origin_id IS NOT NULL AND amount>0)),
 UNIQUE(source_type,source_id,origin_id)
);
INSERT INTO credit_ledger_0133(id,source_type,source_id,origin_id,currency,amount,created_at,created_by) SELECT id,source_type,source_id,origin_id,currency,amount,created_at,created_by FROM credit_ledger;
DROP TABLE credit_ledger;
ALTER TABLE credit_ledger_0133 RENAME TO credit_ledger;
CREATE UNIQUE INDEX idx_credit_ledger_origin_source ON credit_ledger(source_type,source_id) WHERE origin_id IS NULL;
CREATE INDEX idx_credit_ledger_consumption ON credit_ledger(origin_id);
CREATE TRIGGER billing_credit_ledger_no_update BEFORE UPDATE ON credit_ledger
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_ledger_no_delete BEFORE DELETE ON credit_ledger
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_ledger_no_replace BEFORE INSERT ON credit_ledger
WHEN EXISTS(SELECT 1 FROM credit_ledger r WHERE r.id=NEW.id OR (r.source_type=NEW.source_type AND r.source_id=NEW.source_id AND r.origin_id IS NEW.origin_id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_ledger_actor BEFORE INSERT ON credit_ledger
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_ledger_source BEFORE INSERT ON credit_ledger
WHEN NEW.source_type='credit_note' AND (NEW.origin_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='draft' WHERE n.id=NEW.source_id AND n.currency=NEW.currency AND NEW.amount<=n.amount AND NOT EXISTS(SELECT 1 FROM credit_note_history x WHERE x.note_id=n.id AND x.version=2)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_reversal_origin BEFORE INSERT ON credit_ledger
WHEN NEW.source_type='payment_reversal' AND (NEW.origin_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.source_id AND r.mode='to_credit' AND r.amount=NEW.amount AND r.currency=NEW.currency AND NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=r.id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_consumption_origin BEFORE INSERT ON credit_ledger
WHEN NEW.source_type IN ('credit_application','refund') AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.origin_id AND l.origin_id IS NULL AND l.currency=NEW.currency AND NEW.amount<0 AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0))>=-NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_consumption_confirmed BEFORE INSERT ON credit_ledger
WHEN NEW.source_type IN ('credit_application','refund') AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.origin_id AND (EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.source_type='credit_note' AND n.id=l.source_id AND h.credit_amount=l.amount) OR EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.source_type='payment_reversal' AND r.id=l.source_id AND r.mode='to_credit' AND r.amount=l.amount)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
-- صف الاسترجاع لازم يطابق صف إلغاء موجود لمرتجع رصيدي بنفس اللوت والمبلغ والعملة (تقفيل بالجدول زي باقي المصادر).
CREATE TRIGGER billing_credit_cancellation_source BEFORE INSERT ON credit_ledger
WHEN NEW.source_type='refund_cancellation' AND NOT EXISTS(SELECT 1 FROM refund_cancellations cc JOIN refunds r ON r.id=cc.refund_id WHERE cc.refund_id=NEW.source_id AND r.credit_lot_id=NEW.origin_id AND r.amount=NEW.amount AND r.currency=NEW.currency)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
-- رجّع العروض والحمايات اللي اتشالت قبل التبديل.
CREATE TRIGGER billing_credit_application_consumption BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=NEW.id AND l.origin_id=NEW.origin_id AND l.amount=-NEW.amount AND l.currency=NEW.currency)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_consumption_count BEFORE INSERT ON credit_applications
WHEN (SELECT COUNT(*) FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=NEW.id)<>1
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_family BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN credit_ledger l ON l.id=NEW.origin_id WHERE i.id=NEW.invoice_id AND l.origin_id IS NULL AND l.currency=NEW.currency AND (EXISTS(SELECT 1 FROM credit_notes n JOIN invoices s ON s.id=n.invoice_id WHERE l.source_type='credit_note' AND n.id=l.source_id AND s.family_id=i.family_id) OR EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts x ON x.id=r.id JOIN payments p ON p.id=r.payment_id WHERE l.source_type='payment_reversal' AND r.id=l.source_id AND p.family_id=i.family_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_lot BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND ((NEW.credit_amount>0 AND NOT EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=NEW.note_id WHERE l.source_type='credit_note' AND l.source_id=n.id AND l.origin_id IS NULL AND l.amount=NEW.credit_amount AND l.currency=n.currency)) OR (NEW.status='confirmed' AND NEW.credit_amount=0 AND EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_note' AND l.source_id=NEW.note_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_balance BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.credit_lot_id AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)-COALESCE((SELECT SUM(a.amount) FROM refund_approvals a WHERE a.credit_lot_id=l.id AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)),0))>=NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_lot BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT (
 EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
 OR EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND l.currency=NEW.currency AND r.amount=l.amount AND r.mode='to_credit' AND r.payment_id=NEW.payment_id AND NOT EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j WHERE NOT EXISTS(SELECT 1 FROM payment_allocation_reversals x WHERE x.reversal_id=r.id AND x.allocation_id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END))))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_reversed BEFORE INSERT ON refund_approvals
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
 AND NOT (NEW.credit_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND r.payment_id=NEW.payment_id AND r.mode='to_credit'))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_consumption BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=NEW.id AND l.origin_id=NEW.credit_lot_id AND l.amount=-NEW.amount AND l.currency=NEW.currency)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_consumption_count BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND (SELECT COUNT(*) FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=NEW.id)<>1
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_lot BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT (
 EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
 OR EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND l.currency=NEW.currency AND r.amount=l.amount AND r.mode='to_credit' AND r.payment_id=NEW.payment_id AND NOT EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j WHERE NOT EXISTS(SELECT 1 FROM payment_allocation_reversals x WHERE x.reversal_id=r.id AND x.allocation_id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END))))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_reversed BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
 AND NOT (NEW.credit_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND r.payment_id=NEW.payment_id AND r.mode='to_credit'))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_cash BEFORE INSERT ON payment_reversal_receipts
WHEN EXISTS(SELECT 1 FROM payment_reversals r JOIN credit_ledger l ON l.source_type='payment_reversal' AND l.source_id=r.id WHERE r.id=NEW.id AND r.mode='cash_correction')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_credit BEFORE INSERT ON payment_reversal_receipts
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.id AND r.mode='to_credit' AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='payment_reversal' AND l.source_id=r.id AND l.origin_id IS NULL AND l.amount=r.amount AND l.currency=r.currency))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE VIEW credit_balance_lots AS
SELECT l.id,l.source_type,l.source_id,i.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)) AS balance
FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed'
WHERE l.source_type='credit_note' AND l.origin_id IS NULL
UNION ALL SELECT l.id,l.source_type,l.source_id,p.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)) AS balance
FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id JOIN payments p ON p.id=r.payment_id
WHERE l.source_type='payment_reversal' AND l.origin_id IS NULL;
CREATE VIEW ledger_credit_application_issues AS
SELECT 'credit_application' AS source_type,a.id AS source_id,issue.value AS issue FROM credit_applications a CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=a.id AND l.origin_id=a.origin_id AND l.amount=-a.amount AND l.currency=a.currency)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=a.journal_id AND j.status='posted')
 WHEN 'amount_mismatch' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=a.journal_id AND j.source_type='credit_application' AND j.source_id=a.id AND j.currency=a.currency AND j.posting_kind='apply')
 ELSE 0 END;
CREATE VIEW ledger_credit_note_issues AS
SELECT 'credit_note' AS source_type,n.id AS source_id,issue.value AS issue FROM credit_notes n CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_note' AND l.source_id=n.id AND NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND h.credit_amount=l.amount))
 WHEN 'missing' THEN EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=h.journal_id AND j.status='posted'))
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=h.journal_id AND j.source_type='credit_note' AND j.source_id=n.id AND j.currency=n.currency AND j.posting_kind='confirm'))
 ELSE 0 END;
CREATE VIEW ledger_legacy_documents AS
SELECT 'invoice' AS source_type,'issue' AS posting_kind,* FROM ledger_legacy_invoice_facts
UNION ALL SELECT 'payment' AS source_type,'record' AS posting_kind,* FROM ledger_legacy_payment_facts
UNION ALL SELECT 'refund' AS source_type,'refund' AS posting_kind,* FROM ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_expected_lines AS
SELECT source_type,source_id,posting_kind,currency,role_code,is_category,debit,credit,NULL AS account_id FROM ledger_legacy_invoice_expected_lines
UNION ALL SELECT * FROM ledger_legacy_payment_expected_lines
UNION ALL SELECT * FROM ledger_legacy_refund_expected_lines;
CREATE VIEW ledger_legacy_issues AS
SELECT * FROM ledger_legacy_invoice_issues
UNION ALL SELECT * FROM ledger_legacy_payment_issues
UNION ALL SELECT * FROM ledger_legacy_refund_issues
UNION ALL SELECT * FROM ledger_legacy_journal_issues
UNION ALL SELECT 'allocation',a.id,'invalid_source' FROM payment_allocations a
 WHERE NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=a.payment_id) OR NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=a.invoice_id);
CREATE VIEW ledger_legacy_refund_expected_lines AS
SELECT 'refund' AS source_type,d.source_id,'refund' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN CASE WHEN r.credit_lot_id IS NULL THEN 'returns' ELSE 'family_credit' END WHEN 2 THEN 'cash' END AS role_code,
 CASE WHEN slot.value=1 AND r.credit_lot_id IS NULL THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit,
 CASE WHEN slot.value=2 THEN (SELECT p.account_id FROM payments p WHERE p.id=r.payment_id) END AS account_id
FROM ledger_legacy_refund_facts d JOIN refunds r ON r.id=d.source_id CROSS JOIN json_each('[1,2]') slot;
CREATE VIEW ledger_legacy_refund_issues AS
SELECT 'refund' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.posting_kind='refund' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'refund' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL AND (e.account_id IS NULL OR l.account_id=e.account_id)))))
 ELSE 0 END;
CREATE TRIGGER ledger_period_actions_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (EXISTS(SELECT 1 FROM ledger_legacy_issues) OR EXISTS(SELECT 1 FROM journal_entries WHERE status='draft'))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
CREATE TRIGGER ledger_period_credit_application_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_credit_application_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
CREATE TRIGGER ledger_period_credit_ledger_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_credit_ledger_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
CREATE TRIGGER ledger_period_credit_note_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_credit_note_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
-- المرتجع الملغي مش التزام: يتشال من عرض الحقائق (ومنها عرض المشاكل وقفل الشهر)، ومجاميع التغطية بقت بدونه.
DROP VIEW IF EXISTS ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_refund_facts AS
SELECT r.id AS source_id,r.currency,r.created_at AS instant,r.amount,r.amount AS gross,0 AS discount,
 CASE
 WHEN (length(r.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(r.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (r.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(r.created_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at) IS r.created_at) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM ledger_legacy_payment_facts p WHERE p.source_id=r.payment_id AND p.valid=1 AND p.currency=r.currency
 AND p.amount>=(SELECT SUM(rr.amount) FROM refunds rr WHERE rr.payment_id=r.payment_id AND NOT EXISTS(SELECT 1 FROM refund_cancellations c WHERE c.refund_id=rr.id)))) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=r.approval_id AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.amount=r.amount
 AND a.allocations_json=r.allocations_json AND a.idempotency_key_hash=r.idempotency_key_hash AND a.reason_code=r.reason_code AND a.requester_actor=r.created_by AND a.created_by<>r.created_by AND a.credit_lot_id IS r.credit_lot_id)) IS NOT TRUE THEN 0
 WHEN (json_type(r.allocations_json)='array') IS NOT TRUE THEN 0
 WHEN (json_array_length(r.allocations_json) BETWEEN 1 AND 50) IS NOT TRUE THEN 0
 WHEN (r.amount=(SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(r.allocations_json) j)) IS NOT TRUE THEN 0
 WHEN ((SELECT COUNT(DISTINCT CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END) FROM json_each(r.allocations_json) j)=json_array_length(r.allocations_json)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM json_each(r.allocations_json) j WHERE json_type(j.value,'$.amount') IS NOT 'integer' OR json_extract(j.value,'$.amount')<=0
 OR NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.deleted_at IS NULL
 AND a.amount>=(SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds rr,json_each(rr.allocations_json) x WHERE rr.payment_id=r.payment_id AND json_extract(x.value,'$.allocation_id')=a.id AND NOT EXISTS(SELECT 1 FROM refund_cancellations c WHERE c.refund_id=rr.id))))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_reversals x WHERE x.payment_id=r.payment_id))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=r.id AND l.origin_id=r.credit_lot_id AND l.amount=-r.amount AND l.currency=r.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM refunds r
WHERE NOT EXISTS(SELECT 1 FROM refund_cancellations c WHERE c.refund_id=r.id);
-- السطور المتوقعة (0095:54) بتتبني من عرض الحقائق اللي فوق، فالمرتجع الملغي يتشال منها تلقائيًا من غير ما نلمسها.
-- استرجاع الرصيد عند إلغاء مرتجع رصيدي: صف موجب بنوع refund_cancellation مربوط بصف الإلغاء.
DROP VIEW IF EXISTS ledger_credit_ledger_issues;
CREATE VIEW ledger_credit_ledger_issues AS
SELECT 'credit_ledger' AS source_type,l.id AS source_id,'invalid_source' AS issue FROM credit_ledger l
WHERE CASE l.source_type
 WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=l.source_id)
 WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=l.source_id AND a.origin_id=l.origin_id AND a.amount=-l.amount AND a.currency=l.currency)
 WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=l.source_id AND r.credit_lot_id=l.origin_id AND r.amount=-l.amount AND r.currency=l.currency)
 WHEN 'refund_cancellation' THEN NOT EXISTS(SELECT 1 FROM refund_cancellations cc JOIN refunds r ON r.id=cc.refund_id WHERE cc.refund_id=l.source_id AND r.credit_lot_id=l.origin_id AND r.amount=l.amount AND r.currency=l.currency)
 ELSE 0 END;
