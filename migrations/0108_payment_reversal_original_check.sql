-- QA-I26 (re-landed; the original 0098 lived only on an unmerged branch): a payment reversal must
-- always sit on a payment that was actually posted to the ledger. Month-close check: a
-- payment_reversal whose payment has no single posted 'record' journal is an orphan.
-- Additive view and close guard only.
CREATE VIEW ledger_payment_reversal_original_issues AS
SELECT 'payment_reversal' AS source_type,r.id AS source_id,'orphan' AS issue FROM payment_reversals r
WHERE (SELECT COUNT(*) FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=r.payment_id AND j.posting_kind='record' AND j.status='posted' AND j.reversal_of IS NULL)<>1;
CREATE TRIGGER ledger_period_payment_reversal_original BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_payment_reversal_original_issues)
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
