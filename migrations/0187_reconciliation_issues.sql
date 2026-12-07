-- 0187 (٧ ديسمبر ٢٠٢٦): جدول بنود المطابقة المادي — قرار الأب بعد ما الفلترة بالفترة من الـ13 view
-- عدّت ميزانية الـstress مرتين (103 و116 ثانية مقابل 40 ثانية للعدّاد لوحده).
-- السبب: الـviews مش بتعرّف «يوم البند»، فكل نداء قراءة كان بيحسبه لكل صف. الجدول بيحسبه مرة واحدة وقت الكتابة،
-- والعدّاد والقايمة بيقرأوا منه بنفس `WHERE period_key = ?` — مصدر واحد وفلتر واحد.
-- الحكم: البند بينتمي لفترة **مستنده** (فاتورة → تاريخ الإصدار، دفعة → paid_at، مرتجع → created_at)،
-- وتاريخ الترحيل بديل لما مفيش مستند. البند اللي تاريخه مش معروف: period_key فاضي ويفضل يمنع الإقفال (fail-closed).
CREATE TABLE reconciliation_issues (
  issue_key    TEXT PRIMARY KEY,             -- source_type|source_id|issue
  source_type  TEXT NOT NULL,
  source_id    TEXT NOT NULL,
  issue        TEXT NOT NULL,
  issue_day    TEXT,                         -- يوم البند (يوم القاهرة) — NULL لو مش معروف
  period_key   TEXT,                         -- YYYY-MM من issue_day
  family_id    TEXT,                         -- NULL للمستندات المؤسسية (مصروف/مرتب/إعلانات)
  currency     TEXT,
  amount       INTEGER,
  status       TEXT,
  accepted     INTEGER NOT NULL DEFAULT 0,   -- من ledger_reconciliation_acceptances وقت التعبئة
  version      INTEGER NOT NULL DEFAULT 1,
  refreshed_at TEXT NOT NULL
);
CREATE INDEX idx_reconciliation_issues_period ON reconciliation_issues(period_key);
CREATE INDEX idx_reconciliation_issues_family_period ON reconciliation_issues(family_id, period_key);
CREATE INDEX idx_reconciliation_issues_accepted_period ON reconciliation_issues(accepted, period_key);

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_legacy_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_credit_note_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_payment_reversal_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_payment_reversal_original_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_credit_application_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_credit_ledger_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_ad_spend_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_ad_spend_observation_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_expense_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_expense_payment_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_payroll_accrual_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM ledger_payroll_payment_issues i;

INSERT OR IGNORE INTO reconciliation_issues (issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at)
SELECT i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type
    WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
    WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
    WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
    WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
    WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
    WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
    WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
    ELSE NULL END,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id)
    WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id)
    WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), (CASE i.source_type
    WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id)
    WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
    ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM refund_cancellation_issues i;

-- البنود المقبولة بتتوارث من سجل القبول (القبول نفسه بيفضل في جدوله للأبد، والعمود ده نسخة للقراءة السريعة).
UPDATE reconciliation_issues
   SET accepted=1
 WHERE EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
               WHERE a.source_type=reconciliation_issues.source_type
                 AND a.source_id=reconciliation_issues.source_id
                 AND a.issue=reconciliation_issues.issue);
