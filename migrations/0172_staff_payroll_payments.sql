-- م230/F6: دفعات مرتبات العاملين — نظير payroll_payments (0043) للمدرسين حرفيًا: نفس الأعمدة، نفس المفاتيح، نفس حراس الفترة والرصيد.
-- موافقة المالك 6 ديسمبر 4:57 ص: «DDL approved as written. Run it.» + «Keep admin able to record the payment, exactly as payroll_payments does.»
-- الجدول ده مش بيحرس الاعتماد ولا العكس: `billing_staff_payroll_settle_owner` (مالك فقط، 0131) سايب زي ما هو.
CREATE TABLE staff_payroll_payments (
 id TEXT PRIMARY KEY NOT NULL, payroll_id TEXT NOT NULL REFERENCES staff_payroll_documents(id), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), payment_date TEXT NOT NULL CHECK(length(payment_date)=10 AND date(payment_date,'+0 days') IS payment_date),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id), idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX idx_staff_payroll_payments_expense ON staff_payroll_payments(payroll_id);
CREATE TRIGGER billing_staff_payroll_payments_no_update BEFORE UPDATE ON staff_payroll_payments
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_payments_no_delete BEFORE DELETE ON staff_payroll_payments
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_payments_no_replace BEFORE INSERT ON staff_payroll_payments
WHEN EXISTS(SELECT 1 FROM staff_payroll_payments r WHERE r.id=NEW.id OR r.journal_id=NEW.journal_id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_payments_actor BEFORE INSERT ON staff_payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_payment_state BEFORE INSERT ON staff_payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.status='confirmed' AND h.currency=NEW.currency AND h.version=(SELECT MAX(x.version) FROM staff_payroll_history x WHERE x.payroll_id=h.payroll_id) AND NEW.payment_date>=h.posting_date)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_payment_balance BEFORE INSERT ON staff_payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.status='confirmed' AND NEW.amount<=h.amount-COALESCE((SELECT SUM(p.amount) FROM staff_payroll_payments p WHERE p.payroll_id=NEW.payroll_id),0))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;

-- مصدرا دفتر الحسابات لمرتبات العاملين (اعتماد/عكس + دفع). مسجّلين **مقفولين** زي كل مصدر تاني:
-- المالك هو اللي بيشغّلهم من «إعدادات الحسابات» ← «مصادر دفتر الحسابات»، فمفيش قيد بيترحّل قبل قراره.
-- من غير التسجيل ده `ledger_journal_insert_guard` (0030:110) بيرفض أي قيد بـsource_type مش مسجّل ونشط.
INSERT INTO financial_source_types(id,code,active,created_at,created_by,updated_at) VALUES
('fs_staff_payroll_accrual','staff_payroll_accrual',0,'2026-12-06T00:00:00.000Z','system:migration_0172','2026-12-06T00:00:00.000Z'),
('fs_staff_payroll_payment','staff_payroll_payment',0,'2026-12-06T00:00:00.000Z','system:migration_0172','2026-12-06T00:00:00.000Z');

-- نفس نمط 0035/0037/0038/0040/0095: مصدر جديد = إعادة تعريف view مطابقة القيود، وإلا كل قيد مرتب عامل
-- يظهر `unsupported_source` في `ledger_legacy_issues` ويقفل إقفال الشهر. القيود العكسية لمرتب عامل مسموحة
-- بنفس شرط مرتب المدرس: مسجّل معكوس، والاعتماد الأصلي مرحّل، ومفيش أي دفعة على السجل.
-- Phase F: two new ledger source types (staff payroll accrual and payment) are seeded active=0, so they must be
-- recognized by the legacy issue view the moment they are enabled: added to the duplicate allowlist, the orphan
-- map and the unsupported_source allowlist, and a staff payroll void (reversal of a posted staff accrual with no
-- payment on that payroll) is recognized like the teacher payroll void. Built on 0138 (the latest definition), so
-- 0104 fx_conversion/owner_drawing/owner_contribution and the 0138 refund-cancellation branch are preserved.
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance','staff_payroll_accrual','staff_payroll_payment') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  WHEN 'credit_note' THEN NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=j.source_id AND h.status='confirmed')
  WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=j.source_id)
  WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=j.source_id)
  WHEN 'ad_spend' THEN NOT EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=j.source_id)
  WHEN 'expense' THEN NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=j.source_id AND h.status='confirmed')
  WHEN 'expense_payment' THEN NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.id=j.source_id)
  WHEN 'payroll_accrual' THEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=j.source_id AND h.status='confirmed')
  WHEN 'payroll_payment' THEN NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.id=j.source_id)
  WHEN 'staff_payroll_accrual' THEN NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=j.source_id AND h.status='confirmed')
  WHEN 'staff_payroll_payment' THEN NOT EXISTS(SELECT 1 FROM staff_payroll_payments p WHERE p.id=j.source_id)
  WHEN 'gateway_fee' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id AND p.deleted_at IS NULL)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN CASE
  WHEN j.posted_count=0 OR j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance','fx_conversion','owner_drawing','owner_contribution','staff_payroll_accrual','staff_payroll_payment') THEN 0
  WHEN j.source_type='journal_reversal' AND j.posted_count=1 THEN CASE
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN expense_history v ON v.journal_id=r.id AND v.status='voided' JOIN expense_history h ON h.expense_id=v.expense_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=v.expense_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN staff_payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN staff_payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM staff_payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN refunds rf ON rf.id=original.source_id JOIN refund_cancellation_receipts x ON x.refund_id=rf.id AND x.journal_id=r.id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND original.source_type='refund' AND original.status='posted') THEN 0 ELSE 1 END
  ELSE 1 END
 ELSE 0 END;
