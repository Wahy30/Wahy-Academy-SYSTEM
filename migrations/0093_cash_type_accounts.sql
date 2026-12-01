-- M7: any account flagged is_cash_type can carry the 'cash' side of payments, refunds and payments out.
-- Additive: new nullable/defaulted columns; triggers re-created with the flag in place of the hardcoded code 'cash'.
ALTER TABLE ledger_accounts ADD COLUMN is_cash_type INTEGER NOT NULL DEFAULT 0 CHECK(is_cash_type IN (0,1));
UPDATE ledger_accounts SET is_cash_type=1 WHERE code IN ('cash','bank','gateway') AND account_type='asset';
ALTER TABLE payments ADD COLUMN account_id TEXT REFERENCES ledger_accounts(id);
DROP TRIGGER billing_payment_reversal_original_cash;
CREATE TRIGGER billing_payment_reversal_original_cash BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.original_journal_id AND a.is_cash_type=1 AND l.category_version_id IS NULL AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_payment_reversal_counterpart;
-- Codex review on PR #22 (finding 2): a cash correction must credit the SAME cash-type account that received the
-- payment, not just any cash-type account; otherwise correcting a bank payment silently deflates the cash account.
CREATE TRIGGER billing_payment_reversal_counterpart BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL
 AND (CASE NEW.mode WHEN 'to_credit' THEN a.code='family_credit'
  ELSE a.is_cash_type=1 AND EXISTS(SELECT 1 FROM journal_lines ol JOIN ledger_accounts oa ON oa.id=ol.account_id WHERE ol.entry_id=NEW.original_journal_id AND oa.is_cash_type=1 AND ol.category_version_id IS NULL AND ol.debit=NEW.amount AND ol.credit=0 AND ol.reverses_line_id IS NULL AND ol.account_id=l.account_id) END))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_credit_refunds_journal_credit;
CREATE TRIGGER billing_credit_refunds_journal_credit BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted') AND a.is_cash_type=1 AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_expense_payment_cash;
CREATE TRIGGER billing_expense_payment_cash BEFORE INSERT ON expense_payments
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.is_cash_type=1 AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
DROP TRIGGER billing_payroll_payment_cash;
CREATE TRIGGER billing_payroll_payment_cash BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.is_cash_type=1 AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
DROP TRIGGER billing_payment_deferral_lines;
CREATE TRIGGER billing_payment_deferral_lines BEFORE INSERT ON payment_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
 OR NOT EXISTS(SELECT 1 FROM payments p JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE p.id=NEW.payment_id AND l.currency=p.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=p.amount AND l.credit=0)
 OR NOT EXISTS(SELECT 1 FROM payments p JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE p.id=NEW.payment_id AND l.currency=p.currency AND a.code='receivable' AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=p.amount)
BEGIN SELECT RAISE(ABORT,'billing_payment_deferral_conflict'); END;
DROP TRIGGER billing_refund_deferral_lines;
CREATE TRIGGER billing_refund_deferral_lines BEFORE INSERT ON refund_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
 OR NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE r.id=NEW.refund_id AND l.currency=r.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=r.amount)
 OR NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id AND a.account_type=c.category_type WHERE r.id=NEW.refund_id AND l.currency=r.currency AND c.code='returns' AND c.category_type='contra_revenue' AND l.reverses_line_id IS NULL AND l.debit=r.amount AND l.credit=0)
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
DROP TRIGGER billing_refund_active_journal;
CREATE TRIGGER billing_refund_active_journal BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NULL AND EXISTS(SELECT 1 FROM financial_source_types WHERE code='refund' AND active=1) AND NOT EXISTS(
 SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted' AND j.currency=NEW.currency AND j.reversal_of IS NULL
 AND j.created_at=NEW.created_at AND j.created_by=NEW.created_by
 AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc)
 AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(j.posting_date,1,7))
 AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)=2
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=j.id AND l.currency=NEW.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=NEW.amount)
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id AND a.account_type=c.category_type WHERE l.entry_id=j.id AND l.currency=NEW.currency AND c.code='returns' AND c.category_type='contra_revenue' AND l.reverses_line_id IS NULL AND l.debit=NEW.amount AND l.credit=0))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP VIEW ledger_legacy_actual_lines;
CREATE VIEW ledger_legacy_actual_lines AS
SELECT l.entry_id,l.currency,l.debit,l.credit,l.reverses_line_id,
 CASE WHEN l.category_version_id IS NULL THEN CASE WHEN a.is_cash_type=1 THEN 'cash' ELSE a.code END ELSE c.code END AS role_code,
 CASE WHEN l.category_version_id IS NULL THEN 0 ELSE 1 END AS is_category,
 CASE WHEN l.category_version_id IS NULL THEN a.id IS NOT NULL
 ELSE h.id IS NOT NULL AND h.account_id=l.account_id AND c.category_type=a.account_type END AS mapping_valid
FROM journal_lines l LEFT JOIN ledger_accounts a ON a.id=l.account_id
LEFT JOIN financial_category_history h ON h.id=l.category_version_id LEFT JOIN financial_categories c ON c.id=h.category_id;
