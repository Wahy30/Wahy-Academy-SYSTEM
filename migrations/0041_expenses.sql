-- Phase E1. Immutable expense document identity, full draft snapshots and payment receipts.
-- Unconfirmed, owner to confirm. Text fields must contain no personal data or secrets.
CREATE TABLE expenses (
 id TEXT PRIMARY KEY NOT NULL, idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE expense_history (
 id TEXT PRIMARY KEY NOT NULL, expense_id TEXT NOT NULL REFERENCES expenses(id), version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 status TEXT NOT NULL CHECK(status IN ('draft','confirmed','cancelled','voided')),
 category_code TEXT NOT NULL REFERENCES financial_categories(code), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), expense_date TEXT NOT NULL CHECK(length(expense_date)=10 AND date(expense_date,'+0 days') IS expense_date),
 payee_label TEXT NOT NULL CHECK(length(payee_label) BETWEEN 1 AND 120),
 description TEXT NOT NULL CHECK(length(description)<=500),
 receipt_ref TEXT CHECK(receipt_ref IS NULL OR (length(receipt_ref) BETWEEN 1 AND 128 AND receipt_ref NOT GLOB '*[^a-zA-Z0-9_:-]*')),
 journal_id TEXT UNIQUE REFERENCES journal_entries(id), category_version_id TEXT REFERENCES financial_category_history(id),
 posting_date TEXT CHECK(posting_date IS NULL OR (length(posting_date)=10 AND date(posting_date,'+0 days') IS posting_date)),
 reason_code TEXT CHECK(reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL,
 UNIQUE(expense_id,version),
 CHECK((status IN ('confirmed','voided') AND journal_id IS NOT NULL AND category_version_id IS NOT NULL AND posting_date IS NOT NULL) OR (status IN ('draft','cancelled') AND journal_id IS NULL AND category_version_id IS NULL AND posting_date IS NULL)),
 CHECK(status<>'voided' OR reason_code IS NOT NULL),
 CHECK(status<>'draft' OR reason_code IS NULL)
);
CREATE INDEX idx_expense_history_period ON expense_history(expense_date,category_code,currency);
CREATE TABLE expense_payments (
 id TEXT PRIMARY KEY NOT NULL, expense_id TEXT NOT NULL REFERENCES expenses(id), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), payment_date TEXT NOT NULL CHECK(length(payment_date)=10 AND date(payment_date,'+0 days') IS payment_date),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id), idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX idx_expense_payments_expense ON expense_payments(expense_id);
CREATE VIEW expense_state AS SELECT h.* FROM expense_history h WHERE h.version=(SELECT MAX(x.version) FROM expense_history x WHERE x.expense_id=h.expense_id);
CREATE TRIGGER billing_expenses_no_update BEFORE UPDATE ON expenses
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expenses_no_delete BEFORE DELETE ON expenses
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expenses_no_replace BEFORE INSERT ON expenses
WHEN EXISTS(SELECT 1 FROM expenses r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expenses_actor BEFORE INSERT ON expenses
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_no_update BEFORE UPDATE ON expense_history
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expense_history_no_delete BEFORE DELETE ON expense_history
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expense_history_no_replace BEFORE INSERT ON expense_history
WHEN EXISTS(SELECT 1 FROM expense_history r WHERE r.id=NEW.id OR (r.expense_id=NEW.expense_id AND r.version=NEW.version) OR r.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_actor BEFORE INSERT ON expense_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_payments_no_update BEFORE UPDATE ON expense_payments
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expense_payments_no_delete BEFORE DELETE ON expense_payments
BEGIN SELECT RAISE(ABORT,'billing_expense_immutable'); END;
CREATE TRIGGER billing_expense_payments_no_replace BEFORE INSERT ON expense_payments
WHEN EXISTS(SELECT 1 FROM expense_payments r WHERE r.id=NEW.id OR r.journal_id=NEW.journal_id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_payments_actor BEFORE INSERT ON expense_payments
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_version BEFORE INSERT ON expense_history
WHEN NEW.version<>COALESCE((SELECT MAX(h.version) FROM expense_history h WHERE h.expense_id=NEW.expense_id),0)+1
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_initial BEFORE INSERT ON expense_history
WHEN NEW.version=1 AND NEW.status<>'draft'
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_transition BEFORE INSERT ON expense_history
WHEN NEW.version>1 AND NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.version=NEW.version-1 AND ((h.status='draft' AND NEW.status IN ('draft','confirmed','cancelled')) OR (h.status='confirmed' AND NEW.status='voided')))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_facts BEFORE INSERT ON expense_history
WHEN NEW.status<>'draft' AND NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.version=NEW.version-1 AND (h.category_code,h.currency,h.amount,h.expense_date,h.payee_label,h.description,h.receipt_ref) IS (NEW.category_code,NEW.currency,NEW.amount,NEW.expense_date,NEW.payee_label,NEW.description,NEW.receipt_ref))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_category BEFORE INSERT ON expense_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.status='draft' OR h.id=NEW.category_version_id))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_history_unpaid BEFORE INSERT ON expense_history
WHEN NEW.status='voided' AND EXISTS(SELECT 1 FROM expense_payments p WHERE p.expense_id=NEW.expense_id)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_payment_state BEFORE INSERT ON expense_payments
WHEN NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.status='confirmed' AND h.currency=NEW.currency AND h.version=(SELECT MAX(x.version) FROM expense_history x WHERE x.expense_id=NEW.expense_id) AND NEW.payment_date>=h.posting_date)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_payment_balance BEFORE INSERT ON expense_payments
WHEN NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.status='confirmed' AND NEW.amount<=h.amount-COALESCE((SELECT SUM(p.amount) FROM expense_payments p WHERE p.expense_id=NEW.expense_id),0))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_pending_adapter BEFORE INSERT ON expense_history
WHEN NEW.status IN ('confirmed','voided')
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_expense_payment_pending_adapter BEFORE INSERT ON expense_payments
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
