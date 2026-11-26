-- Phase A pilot. Unconfirmed, owner to confirm. Reviewed by ChatGPT only, not independent human review.
-- Only new tables; no posting adapters or production period-close API.
CREATE TABLE ledger_accounts (
  id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 1 AND 64 AND code NOT GLOB '*[^a-z0-9_]*'),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
  account_type TEXT NOT NULL CHECK(account_type IN ('asset','liability','equity','revenue','expense','contra_revenue')),
  active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE financial_categories (
  id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 1 AND 64 AND code NOT GLOB '*[^a-z0-9_]*'),
  category_type TEXT NOT NULL CHECK(category_type IN ('revenue','expense','contra_revenue')), created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE financial_category_history (
  id TEXT PRIMARY KEY NOT NULL, category_id TEXT NOT NULL REFERENCES financial_categories(id),
  version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 120), account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL, created_by TEXT NOT NULL, UNIQUE(category_id,version)
);
CREATE INDEX idx_fin_category_account ON financial_category_history(account_id);
CREATE TABLE financial_source_types (
  id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 1 AND 64 AND code NOT GLOB '*[^a-z0-9_]*'),
  active INTEGER NOT NULL CHECK(active IN (0,1)), created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE period_locks (
  id TEXT PRIMARY KEY NOT NULL, period TEXT NOT NULL UNIQUE CHECK(length(period)=7 AND date(period||'-01','+0 days') IS period||'-01'),
  created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY NOT NULL, source_type TEXT NOT NULL REFERENCES financial_source_types(code),
  source_id TEXT NOT NULL CHECK(length(source_id)=26 AND substr(source_id,1,1) GLOB '[0-7]' AND source_id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  posting_kind TEXT NOT NULL CHECK(length(posting_kind) BETWEEN 1 AND 64 AND posting_kind NOT GLOB '*[^a-z0-9_]*'),
  posting_date TEXT NOT NULL CHECK(length(posting_date)=10 AND date(posting_date,'+0 days') IS posting_date), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  reversal_of TEXT UNIQUE REFERENCES journal_entries(id), status TEXT NOT NULL CHECK(status IN ('draft','posted')),
  posted_at TEXT, created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(source_type,source_id,posting_kind), UNIQUE(id,currency),
  CHECK((status='draft' AND posted_at IS NULL) OR (status='posted' AND posted_at IS NOT NULL))
);
CREATE INDEX idx_journal_period ON journal_entries(posting_date,currency,status);
CREATE TABLE journal_lines (
  id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id), category_version_id TEXT REFERENCES financial_category_history(id),
  debit INTEGER NOT NULL CHECK(typeof(debit)='integer' AND debit BETWEEN 0 AND 9007199254740991),
  credit INTEGER NOT NULL CHECK(typeof(credit)='integer' AND credit BETWEEN 0 AND 9007199254740991),
  reverses_line_id TEXT REFERENCES journal_lines(id), created_at TEXT NOT NULL, created_by TEXT NOT NULL,
  FOREIGN KEY(entry_id,currency) REFERENCES journal_entries(id,currency),
  UNIQUE(entry_id,reverses_line_id), CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0))
);
CREATE INDEX idx_journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines(account_id,entry_id);
CREATE INDEX idx_journal_lines_category ON journal_lines(category_version_id,entry_id);
CREATE INDEX idx_journal_lines_reverses ON journal_lines(reverses_line_id);
CREATE TRIGGER ledger_ledger_accounts_no_delete BEFORE DELETE ON ledger_accounts
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_ledger_accounts_no_replace BEFORE INSERT ON ledger_accounts
WHEN EXISTS(SELECT 1 FROM ledger_accounts r WHERE r.id=NEW.id OR r.code=NEW.code)
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_ledger_accounts_no_rewrite BEFORE UPDATE ON ledger_accounts
WHEN NEW.id IS NOT OLD.id OR NEW.code IS NOT OLD.code OR NEW.account_type IS NOT OLD.account_type OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_categories_no_delete BEFORE DELETE ON financial_categories
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_categories_no_replace BEFORE INSERT ON financial_categories
WHEN EXISTS(SELECT 1 FROM financial_categories r WHERE r.id=NEW.id OR r.code=NEW.code)
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_financial_categories_no_rewrite BEFORE UPDATE ON financial_categories
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_category_history_no_delete BEFORE DELETE ON financial_category_history
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_category_history_no_replace BEFORE INSERT ON financial_category_history
WHEN EXISTS(SELECT 1 FROM financial_category_history r WHERE r.id=NEW.id OR (r.category_id=NEW.category_id AND r.version=NEW.version))
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_financial_category_history_no_rewrite BEFORE UPDATE ON financial_category_history
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_source_types_no_delete BEFORE DELETE ON financial_source_types
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_financial_source_types_no_replace BEFORE INSERT ON financial_source_types
WHEN EXISTS(SELECT 1 FROM financial_source_types r WHERE r.id=NEW.id OR r.code=NEW.code)
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_financial_source_types_no_rewrite BEFORE UPDATE ON financial_source_types
WHEN NEW.id IS NOT OLD.id OR NEW.code IS NOT OLD.code OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_period_locks_no_delete BEFORE DELETE ON period_locks
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_period_locks_no_replace BEFORE INSERT ON period_locks
WHEN EXISTS(SELECT 1 FROM period_locks r WHERE r.id=NEW.id OR r.period=NEW.period)
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_period_locks_no_rewrite BEFORE UPDATE ON period_locks
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_journal_entries_no_delete BEFORE DELETE ON journal_entries
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_journal_entries_no_replace BEFORE INSERT ON journal_entries
WHEN EXISTS(SELECT 1 FROM journal_entries r WHERE r.id=NEW.id OR (r.source_type=NEW.source_type AND r.source_id=NEW.source_id AND r.posting_kind=NEW.posting_kind) OR (NEW.reversal_of IS NOT NULL AND r.reversal_of=NEW.reversal_of))
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_journal_lines_no_delete BEFORE DELETE ON journal_lines
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_journal_lines_no_replace BEFORE INSERT ON journal_lines
WHEN EXISTS(SELECT 1 FROM journal_lines r WHERE r.id=NEW.id OR (NEW.reverses_line_id IS NOT NULL AND r.entry_id=NEW.entry_id AND r.reverses_line_id=NEW.reverses_line_id))
BEGIN SELECT RAISE(ABORT,'ledger_duplicate'); END;
CREATE TRIGGER ledger_journal_lines_no_rewrite BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_category_version_guard BEFORE INSERT ON financial_category_history
WHEN NEW.version<>COALESCE((SELECT MAX(version) FROM financial_category_history WHERE category_id=NEW.category_id),0)+1
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN ledger_accounts a ON a.id=NEW.account_id WHERE c.id=NEW.category_id AND c.category_type=a.account_type AND (NEW.active=0 OR a.active=1))
BEGIN SELECT RAISE(ABORT,'ledger_mapping_conflict'); END;
CREATE TRIGGER ledger_period_lock_guard BEFORE INSERT ON period_locks
WHEN EXISTS(SELECT 1 FROM journal_entries j WHERE substr(j.posting_date,1,7)=NEW.period AND j.status='draft')
BEGIN SELECT RAISE(ABORT,'ledger_unposted'); END;
CREATE TRIGGER ledger_journal_insert_guard BEFORE INSERT ON journal_entries
WHEN NEW.status<>'draft' OR NEW.posted_at IS NOT NULL OR EXISTS(SELECT 1 FROM period_locks p WHERE p.period=substr(NEW.posting_date,1,7))
 OR NOT EXISTS(SELECT 1 FROM financial_source_types s WHERE s.code=NEW.source_type AND s.active=1)
 OR (NEW.reversal_of IS NULL AND NEW.source_type='journal_reversal')
 OR (NEW.reversal_of IS NOT NULL AND (NEW.source_type<>'journal_reversal' OR NEW.source_id<>NEW.reversal_of OR NEW.posting_kind<>'reverse'))
 OR (NEW.reversal_of IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND j.status='posted' AND j.reversal_of IS NULL AND j.currency=NEW.currency AND j.posting_date<=NEW.posting_date))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER ledger_line_insert_guard BEFORE INSERT ON journal_lines
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.entry_id AND j.currency=NEW.currency AND j.status='draft'
 AND NOT EXISTS(SELECT 1 FROM period_locks p WHERE p.period=substr(j.posting_date,1,7))
 AND (SELECT COUNT(*) FROM journal_lines WHERE entry_id=j.id)<20
 AND ((j.reversal_of IS NULL AND NEW.reverses_line_id IS NULL AND EXISTS(SELECT 1 FROM ledger_accounts a WHERE a.id=NEW.account_id AND a.active=1 AND
  ((a.account_type IN ('revenue','expense','contra_revenue') AND EXISTS(SELECT 1 FROM financial_category_history h JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id
  WHERE h.id=NEW.category_version_id AND h.account_id=NEW.account_id AND c.category_type=a.account_type AND h.active=1 AND a.active=1
  AND h.version=(SELECT MAX(h2.version) FROM financial_category_history h2 WHERE h2.category_id=h.category_id)))
    OR (a.account_type IN ('asset','liability','equity') AND NEW.category_version_id IS NULL))))
 OR (j.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_lines o WHERE o.id=NEW.reverses_line_id AND o.entry_id=j.reversal_of
 AND o.account_id=NEW.account_id AND o.category_version_id IS NEW.category_version_id AND o.currency=NEW.currency AND o.debit=NEW.credit AND o.credit=NEW.debit))))
BEGIN SELECT RAISE(ABORT,'ledger_line_conflict'); END;
CREATE TRIGGER ledger_journal_finalize_guard BEFORE UPDATE ON journal_entries
WHEN OLD.status<>'draft' OR NEW.status<>'posted' OR NEW.posted_at IS NULL OR NEW.updated_at IS NOT NEW.posted_at OR NEW.id IS NOT OLD.id OR NEW.source_type IS NOT OLD.source_type OR NEW.source_id IS NOT OLD.source_id OR NEW.posting_kind IS NOT OLD.posting_kind OR NEW.posting_date IS NOT OLD.posting_date OR NEW.currency IS NOT OLD.currency OR NEW.reversal_of IS NOT OLD.reversal_of OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by
 OR EXISTS(SELECT 1 FROM period_locks p WHERE p.period=substr(NEW.posting_date,1,7))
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
