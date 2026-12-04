-- t21 inherited finding: the draft-to-posted finalize guard (0033) checked only the draft's own month,
-- so closing a LATER month (raw legacy lock or versioned close) did not block finalizing an earlier
-- balanced draft, moving cumulative balances behind the later lock. Insert is already inclusive
-- (0033 same-month guard + 0083 later-month guard). This makes finalization inclusive too.
CREATE TRIGGER ledger_journal_finalize_later_period_guard BEFORE UPDATE ON journal_entries
WHEN NEW.status='posted' AND OLD.status='draft'
 AND EXISTS(SELECT 1 FROM ledger_effective_period_locks p WHERE p.period>substr(NEW.posting_date,1,7))
BEGIN SELECT RAISE(ABORT,'ledger_finalize_conflict'); END;
