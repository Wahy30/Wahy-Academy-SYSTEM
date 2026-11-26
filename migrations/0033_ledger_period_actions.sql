-- Phase B: append-only lock/reopen history. Legacy raw lock rows remain immutable baseline (version 0).
-- The owner-facing close path checks every currently visible legacy discrepancy, including disabled sources.
CREATE TABLE period_lock_actions (
  id TEXT PRIMARY KEY NOT NULL,
  period TEXT NOT NULL CHECK(length(period)=7 AND date(period||'-01','+0 days') IS period||'-01'),
  version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
  action TEXT NOT NULL CHECK(action IN ('close','reopen')),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  UNIQUE(period,version)
);
CREATE VIEW ledger_effective_period_locks AS
SELECT l.period FROM period_locks l WHERE NOT EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.period=l.period)
UNION ALL SELECT a.period FROM period_lock_actions a WHERE a.action='close' AND a.version=(SELECT MAX(b.version) FROM period_lock_actions b WHERE b.period=a.period);
CREATE TRIGGER ledger_period_actions_no_update BEFORE UPDATE ON period_lock_actions
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_period_actions_no_delete BEFORE DELETE ON period_lock_actions
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_period_actions_no_replace BEFORE INSERT ON period_lock_actions
WHEN EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=NEW.id OR (a.period=NEW.period AND a.version=NEW.version))
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_period_actions_guard BEFORE INSERT ON period_lock_actions
WHEN NEW.version<>COALESCE((SELECT MAX(a.version) FROM period_lock_actions a WHERE a.period=NEW.period),0)+1
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role='owner' AND u.active=1 AND u.deleted_at IS NULL)
 OR (NEW.action='close' AND EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=NEW.period))
 OR (NEW.action='reopen' AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=NEW.period))
BEGIN SELECT RAISE(ABORT,'ledger_period_conflict'); END;
CREATE TRIGGER ledger_period_actions_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (EXISTS(SELECT 1 FROM ledger_legacy_issues) OR EXISTS(SELECT 1 FROM journal_entries WHERE status='draft'))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
-- Do not allow a raw legacy lock to overwrite a versioned close/reopen state.
CREATE TRIGGER ledger_period_baseline_guard BEFORE INSERT ON period_locks
WHEN EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.period=NEW.period)
BEGIN SELECT RAISE(ABORT,'ledger_period_conflict'); END;
DROP TRIGGER ledger_journal_insert_guard;
CREATE TRIGGER ledger_journal_insert_guard BEFORE INSERT ON journal_entries
WHEN NEW.status<>'draft' OR NEW.posted_at IS NOT NULL OR EXISTS(SELECT 1 FROM ledger_effective_period_locks p WHERE p.period=substr(NEW.posting_date,1,7))
 OR NOT EXISTS(SELECT 1 FROM financial_source_types s WHERE s.code=NEW.source_type AND s.active=1)
 OR (NEW.reversal_of IS NULL AND NEW.source_type='journal_reversal')
 OR (NEW.reversal_of IS NOT NULL AND (NEW.source_type<>'journal_reversal' OR NEW.source_id<>NEW.reversal_of OR NEW.posting_kind<>'reverse'))
 OR (NEW.reversal_of IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.status='posted' AND j.reversal_of IS NULL AND j.currency=NEW.currency AND j.posting_date<=NEW.posting_date))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
DROP TRIGGER ledger_line_insert_guard;
CREATE TRIGGER ledger_line_insert_guard BEFORE INSERT ON journal_lines
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.entry_id AND j.currency=NEW.currency AND j.status='draft'
 AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks p WHERE p.period=substr(j.posting_date,1,7))
 AND (SELECT COUNT(*) FROM journal_lines WHERE entry_id=j.id)<20
 AND ((j.reversal_of IS NULL AND NEW.reverses_line_id IS NULL AND EXISTS(SELECT 1 FROM ledger_accounts a WHERE a.id=NEW.account_id AND a.active=1 AND
  ((a.account_type IN ('revenue','expense','contra_revenue') AND EXISTS(SELECT 1 FROM financial_category_history h JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id
  WHERE h.id=NEW.category_version_id AND h.account_id=NEW.account_id AND c.category_type=a.account_type AND h.active=1 AND a.active=1
  AND h.version=(SELECT MAX(h2.version) FROM financial_category_history h2 WHERE h2.category_id=h.category_id)))
    OR (a.account_type IN ('asset','liability','equity') AND NEW.category_version_id IS NULL))))
 OR (j.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_lines o WHERE o.id=NEW.reverses_line_id AND o.entry_id=j.reversal_of
 AND o.account_id=NEW.account_id AND o.category_version_id IS NEW.category_version_id AND o.currency=NEW.currency AND o.debit=NEW.credit AND o.credit=NEW.debit))))
BEGIN SELECT RAISE(ABORT,'ledger_line_conflict'); END;
DROP TRIGGER ledger_journal_finalize_guard;
CREATE TRIGGER ledger_journal_finalize_guard BEFORE UPDATE ON journal_entries
WHEN OLD.status<>'draft' OR NEW.status<>'posted' OR NEW.posted_at IS NULL OR NEW.updated_at IS NOT NEW.posted_at OR NEW.id IS NOT OLD.id OR NEW.source_type IS NOT OLD.source_type OR NEW.source_id IS NOT OLD.source_id OR NEW.posting_kind IS NOT OLD.posting_kind OR NEW.posting_date IS NOT OLD.posting_date OR NEW.currency IS NOT OLD.currency OR NEW.reversal_of IS NOT OLD.reversal_of OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks p WHERE p.period=substr(NEW.posting_date,1,7))
 OR NOT EXISTS(SELECT 1 FROM financial_source_types s WHERE s.code=NEW.source_type AND s.active=1)
 OR (SELECT COUNT(*) FROM journal_lines WHERE entry_id=NEW.id) NOT BETWEEN 2 AND 20
 OR EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=NEW.id AND l.currency<>NEW.currency)
 OR NOT EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=NEW.id GROUP BY l.currency HAVING SUM(l.debit)=SUM(l.credit) AND SUM(l.debit) BETWEEN 1 AND 9007199254740991)
 OR (NEW.reversal_of IS NULL AND EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=NEW.id AND (l.reverses_line_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM ledger_accounts a WHERE a.id=l.account_id AND a.active=1 AND
  ((a.account_type IN ('revenue','expense','contra_revenue') AND EXISTS(SELECT 1 FROM financial_category_history h JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id
  WHERE h.id=l.category_version_id AND h.account_id=l.account_id AND c.category_type=a.account_type AND h.active=1 AND a.active=1
  AND h.version=(SELECT MAX(h2.version) FROM financial_category_history h2 WHERE h2.category_id=h.category_id)))
    OR (a.account_type IN ('asset','liability','equity') AND l.category_version_id IS NULL))))))
 OR (NEW.reversal_of IS NOT NULL AND (
   NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.status='posted' AND j.reversal_of IS NULL AND j.currency=NEW.currency AND j.posting_date<=NEW.posting_date)
   OR (SELECT COUNT(*) FROM journal_lines WHERE entry_id=NEW.id)<>(SELECT COUNT(*) FROM journal_lines WHERE entry_id=NEW.reversal_of)
   OR EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=NEW.id AND NOT EXISTS(SELECT 1 FROM journal_lines o WHERE o.id=l.reverses_line_id AND o.entry_id=NEW.reversal_of AND o.account_id=l.account_id AND o.category_version_id IS l.category_version_id AND o.currency=l.currency AND o.debit=l.credit AND o.credit=l.debit))))
BEGIN SELECT RAISE(ABORT,'ledger_finalize_conflict'); END;
