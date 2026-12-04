-- QA retest defect (رِلي المنسق 7:11 م): every completed refund cancellation blocks the month close forever —
-- its journal_reversal entry (reversal_of a posted refund journal) was flagged unsupported_source because the
-- 0104 view exempts invoice/expense/payroll reversals only. Redefine the view (never edit 0104) adding one WHEN:
-- a posted reverse entry whose reversal_of is a posted refund journal with a completion receipt is a recognized
-- refund cancellation (cash and credit paths produce exactly this one journal; the credit path adds only a
-- credit_lot_restores row). ELSE 1 stays: unknown sources still block the close.
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance') AND j.posted_count>1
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
  WHEN 'gateway_fee' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id AND p.deleted_at IS NULL)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN CASE
  WHEN j.posted_count=0 OR j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance','fx_conversion','owner_drawing','owner_contribution') THEN 0
  WHEN j.source_type='journal_reversal' AND j.posted_count=1 THEN CASE
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN expense_history v ON v.journal_id=r.id AND v.status='voided' JOIN expense_history h ON h.expense_id=v.expense_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=v.expense_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN refunds rf ON rf.id=original.source_id JOIN refund_cancellation_receipts x ON x.refund_id=rf.id AND x.journal_id=r.id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND original.source_type='refund' AND original.status='posted') THEN 0 ELSE 1 END
  ELSE 1 END
 ELSE 0 END;;
