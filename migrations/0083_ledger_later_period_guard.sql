-- Ahmed, 29 Nov 2026: a closed month stays untouched. A journal may post only into a month with no closed
-- month after it, so reopening an earlier month cannot move a later closed month's cumulative balances.
-- Late entries post in the first month after the last closed month (ledger-deferral.ts) and keep their real date.
CREATE TRIGGER ledger_journal_later_period_guard BEFORE INSERT ON journal_entries
WHEN EXISTS(SELECT 1 FROM ledger_effective_period_locks p WHERE p.period>substr(NEW.posting_date,1,7))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
