-- t20 finding 3 (audit): cash-role reconciliation accepted a posting to the WRONG cash account.
-- ledger_legacy_actual_lines mapped every cash-type account to role 'cash' without the account id,
-- so a payment received into the bank but journaled onto the cash drawer reconciled clean.
-- Fix: expose the actual account id in the view, and wherever the expected line names an account
-- (payment cash slot, refund cash slot — 0095), require the same account. Pre-0093 sources with a
-- null account id keep the role-only fallback. The deferral guards get the same identity check.

DROP VIEW ledger_legacy_payment_issues;
DROP VIEW ledger_legacy_refund_issues;
DROP VIEW ledger_legacy_actual_lines;
CREATE VIEW ledger_legacy_actual_lines AS
SELECT l.entry_id,l.currency,l.debit,l.credit,l.reverses_line_id,l.account_id,
 CASE WHEN l.category_version_id IS NULL THEN CASE WHEN a.is_cash_type=1 THEN 'cash' ELSE a.code END ELSE c.code END AS role_code,
 CASE WHEN l.category_version_id IS NULL THEN 0 ELSE 1 END AS is_category,
 CASE WHEN l.category_version_id IS NULL THEN a.id IS NOT NULL
 ELSE h.id IS NOT NULL AND h.account_id=l.account_id AND c.category_type=a.account_type END AS mapping_valid
FROM journal_lines l LEFT JOIN ledger_accounts a ON a.id=l.account_id
LEFT JOIN financial_category_history h ON h.id=l.category_version_id LEFT JOIN financial_categories c ON c.id=h.category_id;

CREATE VIEW ledger_legacy_payment_issues AS
SELECT 'payment' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR EXISTS(SELECT 1 FROM ledger_payment_allocation_audit_issues a WHERE a.source_id=d.source_id) OR NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.posting_kind='record' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'record' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL AND (e.account_id IS NULL OR l.account_id=e.account_id)))))
 ELSE 0 END;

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

-- Same identity check on the deferral guards: the deferred journal's cash leg must hit the account
-- the payment actually names (fall back to role-only when the payment predates 0093).
DROP TRIGGER billing_payment_deferral_lines;
CREATE TRIGGER billing_payment_deferral_lines BEFORE INSERT ON payment_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
 OR NOT EXISTS(SELECT 1 FROM payments p JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE p.id=NEW.payment_id AND l.currency=p.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=p.amount AND l.credit=0 AND (p.account_id IS NULL OR l.account_id=p.account_id))
 OR NOT EXISTS(SELECT 1 FROM payments p JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE p.id=NEW.payment_id AND l.currency=p.currency AND a.code='receivable' AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=p.amount)
BEGIN SELECT RAISE(ABORT,'billing_payment_deferral_conflict'); END;

DROP TRIGGER billing_refund_deferral_lines;
CREATE TRIGGER billing_refund_deferral_lines BEFORE INSERT ON refund_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
 OR NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE r.id=NEW.refund_id AND l.currency=r.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=r.amount AND ((SELECT p.account_id FROM payments p WHERE p.id=r.payment_id) IS NULL OR l.account_id=(SELECT p.account_id FROM payments p WHERE p.id=r.payment_id)))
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
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=j.id AND l.currency=NEW.currency AND a.is_cash_type=1 AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND ((SELECT p.account_id FROM payments p WHERE p.id=NEW.payment_id) IS NULL OR l.account_id=(SELECT p.account_id FROM payments p WHERE p.id=NEW.payment_id)))
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id AND a.account_type=c.category_type WHERE l.entry_id=j.id AND l.currency=NEW.currency AND c.code='returns' AND c.category_type='contra_revenue' AND l.reverses_line_id IS NULL AND l.debit=NEW.amount AND l.credit=0))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
