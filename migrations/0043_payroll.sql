-- Phase F1: teacher-linked payroll documents, immutable financial snapshots; unconfirmed, owner to confirm.
CREATE TABLE payroll_documents (
 id TEXT PRIMARY KEY NOT NULL, idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE payroll_history (
 id TEXT PRIMARY KEY NOT NULL, payroll_id TEXT NOT NULL REFERENCES payroll_documents(id), version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 status TEXT NOT NULL CHECK(status IN ('draft','confirmed','cancelled','voided')),
 category_code TEXT NOT NULL REFERENCES financial_categories(code), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), period_end TEXT NOT NULL CHECK(length(period_end)=10 AND date(period_end,'+0 days') IS period_end),
 teacher_id TEXT NOT NULL REFERENCES teachers(id), period_start TEXT NOT NULL CHECK(length(period_start)=10 AND date(period_start,'+0 days') IS period_start),
 journal_id TEXT UNIQUE REFERENCES journal_entries(id), category_version_id TEXT REFERENCES financial_category_history(id),
 posting_date TEXT CHECK(posting_date IS NULL OR (length(posting_date)=10 AND date(posting_date,'+0 days') IS posting_date)),
 reason_code TEXT CHECK(reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL,
 UNIQUE(payroll_id,version),
 CHECK(period_start<=period_end),
 CHECK((status IN ('confirmed','voided') AND journal_id IS NOT NULL AND category_version_id IS NOT NULL AND posting_date IS NOT NULL) OR (status IN ('draft','cancelled') AND journal_id IS NULL AND category_version_id IS NULL AND posting_date IS NULL)),
 CHECK(status<>'voided' OR reason_code IS NOT NULL),
 CHECK(status<>'draft' OR reason_code IS NULL)
);
CREATE INDEX idx_payroll_history_period ON payroll_history(period_end,category_code,currency);
CREATE INDEX idx_payroll_teacher_period ON payroll_history(teacher_id,period_start,period_end);
CREATE TABLE payroll_payments (
 id TEXT PRIMARY KEY NOT NULL, payroll_id TEXT NOT NULL REFERENCES payroll_documents(id), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), payment_date TEXT NOT NULL CHECK(length(payment_date)=10 AND date(payment_date,'+0 days') IS payment_date),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id), idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX idx_payroll_payments_expense ON payroll_payments(payroll_id);
CREATE VIEW payroll_state AS SELECT h.* FROM payroll_history h WHERE h.version=(SELECT MAX(x.version) FROM payroll_history x WHERE x.payroll_id=h.payroll_id);
CREATE TRIGGER billing_payroll_documents_no_update BEFORE UPDATE ON payroll_documents
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_documents_no_delete BEFORE DELETE ON payroll_documents
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_documents_no_replace BEFORE INSERT ON payroll_documents
WHEN EXISTS(SELECT 1 FROM payroll_documents r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_documents_actor BEFORE INSERT ON payroll_documents
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_no_update BEFORE UPDATE ON payroll_history
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_history_no_delete BEFORE DELETE ON payroll_history
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_history_no_replace BEFORE INSERT ON payroll_history
WHEN EXISTS(SELECT 1 FROM payroll_history r WHERE r.id=NEW.id OR (r.payroll_id=NEW.payroll_id AND r.version=NEW.version) OR r.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_actor BEFORE INSERT ON payroll_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payments_no_update BEFORE UPDATE ON payroll_payments
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_payments_no_delete BEFORE DELETE ON payroll_payments
BEGIN SELECT RAISE(ABORT,'billing_payroll_immutable'); END;
CREATE TRIGGER billing_payroll_payments_no_replace BEFORE INSERT ON payroll_payments
WHEN EXISTS(SELECT 1 FROM payroll_payments r WHERE r.id=NEW.id OR r.journal_id=NEW.journal_id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payments_actor BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_version BEFORE INSERT ON payroll_history
WHEN NEW.version<>COALESCE((SELECT MAX(h.version) FROM payroll_history h WHERE h.payroll_id=NEW.payroll_id),0)+1
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_initial BEFORE INSERT ON payroll_history
WHEN NEW.version=1 AND NEW.status<>'draft'
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_transition BEFORE INSERT ON payroll_history
WHEN NEW.version>1 AND NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND ((h.status='draft' AND NEW.status IN ('draft','confirmed','cancelled')) OR (h.status='confirmed' AND NEW.status='voided')))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_facts BEFORE INSERT ON payroll_history
WHEN NEW.status<>'draft' AND NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.category_code,h.currency,h.amount,h.period_end,h.teacher_id,h.period_start) IS (NEW.category_code,NEW.currency,NEW.amount,NEW.period_end,NEW.teacher_id,NEW.period_start))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_category BEFORE INSERT ON payroll_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.status='draft' OR h.id=NEW.category_version_id))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_history_unpaid BEFORE INSERT ON payroll_history
WHEN NEW.status='voided' AND EXISTS(SELECT 1 FROM payroll_payments p WHERE p.payroll_id=NEW.payroll_id)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_state BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.status='confirmed' AND h.currency=NEW.currency AND h.version=(SELECT MAX(x.version) FROM payroll_history x WHERE x.payroll_id=NEW.payroll_id) AND NEW.payment_date>=h.posting_date)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_balance BEFORE INSERT ON payroll_payments
WHEN NOT EXISTS(SELECT 1 FROM payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.status='confirmed' AND NEW.amount<=h.amount-COALESCE((SELECT SUM(p.amount) FROM payroll_payments p WHERE p.payroll_id=NEW.payroll_id),0))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_pending_adapter BEFORE INSERT ON payroll_history
WHEN NEW.status IN ('confirmed','voided')
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_payment_pending_adapter BEFORE INSERT ON payroll_payments
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_teacher_live BEFORE INSERT ON payroll_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.id=NEW.teacher_id AND t.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_payroll_confirm_overlap BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM payroll_history h WHERE h.teacher_id=NEW.teacher_id AND h.payroll_id<>NEW.payroll_id AND h.status='confirmed' AND h.period_start<=NEW.period_end AND h.period_end>=NEW.period_start AND NOT EXISTS(SELECT 1 FROM payroll_history v WHERE v.payroll_id=h.payroll_id AND v.status='voided'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
