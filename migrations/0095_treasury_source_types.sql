-- M8/M9/M10: explicit owner-entered postings (gateway fee, opening balance, internal transfer).
-- Seeded DISABLED like every other source: the owner switches them on with the same gate as the other ledger sources (A05), so nothing posts on production before that.
INSERT INTO financial_source_types(id,code,active,created_at,created_by,updated_at) VALUES
('fs_gateway_fee','gateway_fee',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_opening_balance','opening_balance',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z'),
('fs_account_transfer','account_transfer',0,'2026-12-01T00:00:00.000Z','system:migration_0095','2026-12-01T00:00:00.000Z');

-- Codex review on PR #22 (finding 1): the 0044 reconciliation view predates these source types, so any posted
-- treasury journal read as unsupported_source and blocked every month close. Register them: gateway_fee orphans
-- against its payment; opening_balance and account_transfer carry no source table, like journal_reversal.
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
  WHEN j.posted_count=0 OR j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','gateway_fee','account_transfer','opening_balance') THEN 0
  WHEN j.source_type='journal_reversal' AND j.posted_count=1 THEN CASE
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN expense_history v ON v.journal_id=r.id AND v.status='voided' JOIN expense_history h ON h.expense_id=v.expense_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=v.expense_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN payroll_history v ON v.journal_id=r.id AND v.status='voided' JOIN payroll_history h ON h.payroll_id=v.payroll_id AND h.status='confirmed' AND h.journal_id=r.reversal_of WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND r.posting_kind='reverse' AND NOT EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=v.payroll_id)) THEN 0
   WHEN EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) THEN 0 ELSE 1 END
  ELSE 1 END
 ELSE 0 END;
-- Codex review on PR #22 (finding 3): the legacy/backfill path rebuilt expected cash lines by role only, so a
-- payment received into a bank account backfilled onto the default cash account. Carry the stored receiving
-- account through the expected lines (mapping() validates it as an active cash-type asset account).
DROP VIEW ledger_legacy_expected_lines;
DROP VIEW ledger_legacy_payment_expected_lines;
DROP VIEW ledger_legacy_refund_expected_lines;
CREATE VIEW ledger_legacy_payment_expected_lines AS
SELECT 'payment' AS source_type,d.source_id,'record' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'cash' WHEN 2 THEN 'receivable' END AS role_code,
 0 AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit,
 CASE WHEN slot.value=1 THEN (SELECT p.account_id FROM payments p WHERE p.id=d.source_id) END AS account_id
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('[1,2]') slot;
CREATE VIEW ledger_legacy_refund_expected_lines AS
SELECT 'refund' AS source_type,d.source_id,'refund' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN CASE WHEN r.credit_lot_id IS NULL THEN 'returns' ELSE 'family_credit' END WHEN 2 THEN 'cash' END AS role_code,
 CASE WHEN slot.value=1 AND r.credit_lot_id IS NULL THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit,
 CASE WHEN slot.value=2 THEN (SELECT p.account_id FROM payments p WHERE p.id=r.payment_id) END AS account_id
FROM ledger_legacy_refund_facts d JOIN refunds r ON r.id=d.source_id CROSS JOIN json_each('[1,2]') slot;
CREATE VIEW ledger_legacy_expected_lines AS
SELECT source_type,source_id,posting_kind,currency,role_code,is_category,debit,credit,NULL AS account_id FROM ledger_legacy_invoice_expected_lines
UNION ALL SELECT * FROM ledger_legacy_payment_expected_lines
UNION ALL SELECT * FROM ledger_legacy_refund_expected_lines;
