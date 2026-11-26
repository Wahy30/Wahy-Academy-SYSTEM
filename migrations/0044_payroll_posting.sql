-- Phase F2: atomic payroll accrual, settlements and exact reversal. Unconfirmed, owner to confirm.
DROP TRIGGER billing_payroll_pending_adapter;
DROP TRIGGER billing_payroll_payment_pending_adapter;
CREATE TRIGGER billing_payroll_confirm_header BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.source_type='payroll_accrual' AND j.source_id=NEW.payroll_id AND j.posting_kind='confirm' AND j.status='posted' AND j.currency=NEW.currency AND j.posting_date=NEW.posting_date AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_count BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_expense BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id WHERE l.entry_id=NEW.journal_id AND h.id=NEW.category_version_id AND c.code=NEW.category_code AND c.category_type='expense' AND l.currency=NEW.currency AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_payable BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='salary_payable' AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_date BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NOT ((NEW.posting_date=NEW.period_end AND NEW.reason_code IS NULL) OR (substr(NEW.posting_date,1,7)>substr(NEW.period_end,1,7) AND NEW.reason_code IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_deferral BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NEW.reason_code IS NOT NULL AND NOT (COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(NEW.period_end,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(NEW.period_end,1,7)) THEN 'close' ELSE 'reopen' END)='close')
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_posting_open BEFORE INSERT ON payroll_history
WHEN NEW.status IN ('confirmed','voided') AND COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(NEW.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(NEW.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_not_reversed BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.reversal_of=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_void_header BEFORE INSERT ON payroll_history
WHEN NEW.status='voided' AND NOT EXISTS(SELECT 1 FROM payroll_history h JOIN journal_entries original ON original.id=h.journal_id JOIN journal_entries j ON j.id=NEW.journal_id WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND h.status='confirmed' AND h.category_version_id=NEW.category_version_id AND j.source_type='journal_reversal' AND j.source_id=original.id AND j.posting_kind='reverse' AND j.reversal_of=original.id AND j.status='posted' AND j.currency=NEW.currency AND j.posting_date=NEW.posting_date)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_void_date BEFORE INSERT ON payroll_history
WHEN NEW.status='voided' AND (date(NEW.created_at) IS NULL OR NEW.posting_date NOT IN (date(NEW.created_at,'+2 hours'),date(NEW.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_reverse_unpaid BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.source_type='payroll_accrual') AND NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.journal_id=NEW.reversal_of AND h.status='confirmed' AND h.version=(SELECT MAX(x.version) FROM payroll_history x WHERE x.payroll_id=h.payroll_id) AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=h.payroll_id))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_payroll_payment_no_reverse BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.source_type='payroll_payment')
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_payroll_journal_source BEFORE INSERT ON journal_entries
WHEN NEW.source_type='payroll_accrual' AND NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=NEW.source_id AND h.status='draft' AND h.version=(SELECT MAX(x.version) FROM payroll_history x WHERE x.payroll_id=h.payroll_id) AND h.currency=NEW.currency AND NEW.posting_kind='confirm' AND NEW.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_payroll_payment_journal_kind BEFORE INSERT ON journal_entries
WHEN NEW.source_type='payroll_payment' AND (NEW.posting_kind<>'pay' OR NEW.reversal_of IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_payroll_payment_original BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM payroll_history h JOIN journal_entries j ON j.id=h.journal_id WHERE h.payroll_id=NEW.payroll_id AND h.status='confirmed' AND j.status='posted' AND j.source_type='payroll_accrual' AND j.source_id=NEW.payroll_id AND j.currency=NEW.currency AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.reversal_of=j.id))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_header BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.source_type='payroll_payment' AND j.source_id=NEW.id AND j.posting_kind='pay' AND j.status='posted' AND j.currency=NEW.currency AND j.posting_date=NEW.payment_date AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_count BEFORE INSERT ON payroll_payments
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_payable BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='salary_payable' AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_cash BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='cash' AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_open BEFORE INSERT ON payroll_payments
WHEN COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(NEW.payment_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(NEW.payment_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE VIEW ledger_payroll_accrual_issues AS
SELECT 'payroll_accrual' AS source_type,e.id AS source_id,issue.value AS issue FROM payroll_documents e CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=e.id AND h.version=1 AND h.status='draft')
 WHEN 'missing' THEN EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=e.id AND h.status IN ('confirmed','voided') AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=h.journal_id AND j.status='posted'))
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM payroll_history h JOIN journal_entries j ON j.id=h.journal_id WHERE h.payroll_id=e.id AND h.status='confirmed' AND (j.source_type<>'payroll_accrual' OR j.source_id<>e.id OR j.currency<>h.currency OR j.posting_kind<>'confirm' OR j.posting_date<>h.posting_date OR EXISTS(SELECT 1 FROM journal_entries r WHERE r.reversal_of=j.id AND NOT EXISTS(SELECT 1 FROM payroll_history v WHERE v.payroll_id=e.id AND v.status='voided' AND v.journal_id=r.id))))
 OR EXISTS(SELECT 1 FROM payroll_history v JOIN journal_entries j ON j.id=v.journal_id WHERE v.payroll_id=e.id AND v.status='voided' AND NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=e.id AND h.status='confirmed' AND h.category_version_id=v.category_version_id AND j.source_type='journal_reversal' AND j.source_id=h.journal_id AND j.reversal_of=h.journal_id AND j.posting_kind='reverse' AND j.currency=v.currency AND j.posting_date=v.posting_date))
 ELSE 0 END;
CREATE VIEW ledger_payroll_payment_issues AS
SELECT 'payroll_payment' AS source_type,p.id AS source_id,issue.value AS issue FROM payroll_payments p CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=p.payroll_id AND h.status='confirmed' AND h.currency=p.currency AND h.posting_date<=p.payment_date AND NOT EXISTS(SELECT 1 FROM payroll_history v WHERE v.payroll_id=h.payroll_id AND v.status='voided'))
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=p.journal_id AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=p.journal_id AND (j.source_type<>'payroll_payment' OR j.source_id<>p.id OR j.currency<>p.currency OR j.posting_kind<>'pay' OR j.posting_date<>p.payment_date))
 ELSE 0 END;
CREATE TRIGGER ledger_period_payroll_accrual_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_payroll_accrual_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
CREATE TRIGGER ledger_period_payroll_payment_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_payroll_payment_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment') AND j.posted_count>1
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
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN CASE
  WHEN j.posted_count=0 OR j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment') THEN 0
  WHEN j.source_type='journal_reversal' AND j.posted_count=1 THEN CASE
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN expense_history v ON v.journal_id=r.id AND v.status='voided' JOIN expense_history h ON h.expense_id=v.expense_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=v.expense_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) THEN 0 ELSE 1 END
  ELSE 1 END
 ELSE 0 END;

