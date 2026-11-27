-- AUD-005: known accounting documents have one journal, independent of posting_kind.
-- Forward-only guard, not a UNIQUE index: historical duplicate rows survive unchanged.
-- Existing reconciliation views continue to flag legacy duplicates and block period closure.
-- Existing tuple replay remains read-only; custom registered sources retain tuple semantics.
CREATE TRIGGER ledger_journal_known_source_once BEFORE INSERT ON journal_entries
WHEN NEW.source_type IN ('invoice','payment','refund','credit_note','credit_application','payment_reversal','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','journal_reversal')
 AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type=NEW.source_type AND j.source_id=NEW.source_id)
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
