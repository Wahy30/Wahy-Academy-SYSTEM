-- Phase G2: append-only posting receipt; spend date is never rewritten by a deferral.
-- A zero observation needs no journal (the ledger requires positive balanced postings).
CREATE TABLE ad_spend_postings (
 id TEXT PRIMARY KEY NOT NULL REFERENCES ad_spend_entries(id), journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id),
 posting_date TEXT NOT NULL CHECK(length(posting_date)=10 AND date(posting_date,'+0 days') IS posting_date),
 category_version_id TEXT NOT NULL REFERENCES financial_category_history(id),
 reason_code TEXT CHECK(reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TRIGGER billing_ad_spend_postings_no_update BEFORE UPDATE ON ad_spend_postings
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_postings_no_delete BEFORE DELETE ON ad_spend_postings
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_immutable'); END;
CREATE TRIGGER billing_ad_spend_postings_no_replace BEFORE INSERT ON ad_spend_postings
WHEN EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=NEW.id OR p.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_actor BEFORE INSERT ON ad_spend_postings
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_header BEFORE INSERT ON ad_spend_postings
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_entries e JOIN journal_entries j ON j.id=NEW.journal_id WHERE e.id=NEW.id AND e.amount<>0 AND j.source_type='ad_spend' AND j.source_id=e.id AND j.posting_kind='spend' AND j.status='posted' AND j.currency=e.currency AND j.posting_date=NEW.posting_date AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_count BEFORE INSERT ON ad_spend_postings
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_expense BEFORE INSERT ON ad_spend_postings
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_entries e JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id WHERE e.id=NEW.id AND h.id=NEW.category_version_id AND c.category_type='expense' AND a.account_type='expense' AND l.currency=e.currency AND l.debit-l.credit=e.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_payable BEFORE INSERT ON ad_spend_postings
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_entries e JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE e.id=NEW.id AND a.code='expense_payable' AND a.account_type='liability' AND l.category_version_id IS NULL AND l.currency=e.currency AND l.credit-l.debit=e.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_day BEFORE INSERT ON ad_spend_postings
WHEN NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.id=NEW.id AND ((NEW.posting_date=e.day AND NEW.reason_code IS NULL) OR (substr(NEW.posting_date,1,7)>substr(e.day,1,7) AND NEW.reason_code IS NOT NULL)))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_original_locked BEFORE INSERT ON ad_spend_postings
WHEN NEW.reason_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.id=NEW.id AND COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(e.day,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(e.day,1,7)) THEN 'close' ELSE 'reopen' END)='close')
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_date_open BEFORE INSERT ON ad_spend_postings
WHEN COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(NEW.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(NEW.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_post_generic_reverse BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.source_type='ad_spend')
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_ad_journal_source BEFORE INSERT ON journal_entries
WHEN NEW.source_type='ad_spend' AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.id=NEW.source_id AND e.amount<>0 AND e.currency=NEW.currency AND NEW.posting_kind='spend' AND NEW.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE VIEW ledger_ad_spend_observation_issues AS
SELECT 'ad_spend_observation' AS source_type,o.id AS source_id,'invalid_source' AS issue
FROM ad_spend_observations o
WHERE (o.previous_id IS NULL OR o.delta<>0)
 AND NOT EXISTS(SELECT 1 FROM ad_spend_entries e WHERE e.observation_id=o.id AND e.amount=o.delta AND e.currency=o.currency);
CREATE VIEW ledger_ad_spend_issues AS
SELECT 'ad_spend' AS source_type,e.id AS source_id,issue.value AS issue
FROM ad_spend_entries e CROSS JOIN json_each('["missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'missing' THEN e.amount<>0 AND NOT EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=e.id)
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=e.id AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=p.journal_id AND j.source_type='ad_spend' AND j.source_id=e.id AND j.currency=e.currency AND j.status='posted' AND j.posting_kind='spend' AND j.posting_date=p.posting_date))
 ELSE 0 END;
CREATE TRIGGER ledger_period_ad_spend_observation_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_ad_spend_observation_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
CREATE TRIGGER ledger_period_ad_spend_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_ad_spend_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  WHEN 'credit_note' THEN NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=j.source_id AND h.status='confirmed')
  WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=j.source_id)
  WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=j.source_id)
  WHEN 'ad_spend' THEN NOT EXISTS(SELECT 1 FROM ad_spend_postings p WHERE p.id=j.source_id)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN j.posted_count>0 AND j.source_type NOT IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application','ad_spend') AND NOT (j.source_type='journal_reversal' AND j.posted_count=1 AND EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))))
 ELSE 0 END;

