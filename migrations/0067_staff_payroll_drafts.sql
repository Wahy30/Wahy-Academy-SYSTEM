-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Staff draft lifecycle only. Money logic reviewed by ChatGPT only, not an independent human review.
CREATE TABLE staff_payroll_documents (
 id TEXT PRIMARY KEY NOT NULL, idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE staff_payroll_history (
 id TEXT PRIMARY KEY NOT NULL, payroll_id TEXT NOT NULL REFERENCES staff_payroll_documents(id), version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 status TEXT NOT NULL CHECK(status IN ('draft','cancelled','confirmed','voided')),
 staff_member_id TEXT NOT NULL REFERENCES staff_members(id), staff_member_version INTEGER NOT NULL CHECK(typeof(staff_member_version)='integer' AND staff_member_version BETWEEN 1 AND 9007199254740991),
 department_code TEXT NOT NULL REFERENCES departments(code), department_version INTEGER NOT NULL CHECK(typeof(department_version)='integer' AND department_version BETWEEN 1 AND 9007199254740991),
 counts_as_acquisition_cost INTEGER NOT NULL CHECK(typeof(counts_as_acquisition_cost)='integer' AND counts_as_acquisition_cost IN (0,1)),
 category_code TEXT NOT NULL REFERENCES financial_categories(code) CHECK(category_code NOT IN ('ads','teacher_pay')), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
 period_start TEXT NOT NULL CHECK(length(period_start)=10 AND date(period_start,'+0 days') IS period_start),
 period_end TEXT NOT NULL CHECK(length(period_end)=10 AND date(period_end,'+0 days') IS period_end),
 journal_id TEXT UNIQUE REFERENCES journal_entries(id), category_version_id TEXT REFERENCES financial_category_history(id),
 posting_date TEXT CHECK(posting_date IS NULL OR (length(posting_date)=10 AND date(posting_date,'+0 days') IS posting_date)),
 reason_code TEXT CHECK(reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, UNIQUE(payroll_id,version),
 CHECK(period_start<=period_end AND substr(period_start,1,7)=substr(period_end,1,7)),
 CHECK((status IN ('draft','cancelled') AND journal_id IS NULL AND category_version_id IS NULL AND posting_date IS NULL) OR (status IN ('confirmed','voided') AND journal_id IS NOT NULL AND category_version_id IS NOT NULL AND posting_date IS NOT NULL)),
 CHECK(status<>'draft' OR reason_code IS NULL), CHECK(status<>'voided' OR reason_code IS NOT NULL)
);
CREATE INDEX idx_staff_payroll_member_period ON staff_payroll_history(staff_member_id,period_start,period_end);
CREATE INDEX idx_staff_payroll_department_period ON staff_payroll_history(department_code,period_end,category_code,currency);
CREATE VIEW staff_payroll_state AS SELECT h.* FROM staff_payroll_history h WHERE h.version=(SELECT MAX(x.version) FROM staff_payroll_history x WHERE x.payroll_id=h.payroll_id);
CREATE TRIGGER billing_staff_payroll_documents_no_update BEFORE UPDATE ON staff_payroll_documents
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_documents_no_delete BEFORE DELETE ON staff_payroll_documents
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_documents_no_replace BEFORE INSERT ON staff_payroll_documents
WHEN EXISTS(SELECT 1 FROM staff_payroll_documents d WHERE d.id=NEW.id OR d.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_documents_actor BEFORE INSERT ON staff_payroll_documents
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_history_no_update BEFORE UPDATE ON staff_payroll_history
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_history_no_delete BEFORE DELETE ON staff_payroll_history
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_immutable'); END;
CREATE TRIGGER billing_staff_payroll_history_no_replace BEFORE INSERT ON staff_payroll_history
WHEN EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.id=NEW.id OR (h.payroll_id=NEW.payroll_id AND h.version=NEW.version) OR h.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_history_actor BEFORE INSERT ON staff_payroll_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_history_version BEFORE INSERT ON staff_payroll_history
WHEN NEW.version<>COALESCE((SELECT MAX(h.version) FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id),0)+1
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_history_initial BEFORE INSERT ON staff_payroll_history
WHEN NEW.version=1 AND (NEW.status<>'draft' OR NOT EXISTS(SELECT 1 FROM staff_payroll_documents d WHERE d.id=NEW.payroll_id AND d.created_by=NEW.created_by AND d.created_at=NEW.created_at))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_history_transition BEFORE INSERT ON staff_payroll_history
WHEN NEW.version>1 AND NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND h.staff_member_id=NEW.staff_member_id AND h.created_at<=NEW.created_at AND ((h.status='draft' AND NEW.status IN ('draft','cancelled','confirmed')) OR (h.status='confirmed' AND NEW.status='voided')))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_cancel_facts BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='cancelled' AND (NEW.reason_code IS NULL OR NEW.reason_code NOT IN ('correction','duplicate','incorrect_calculation','retired_category') OR NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.staff_member_id,h.staff_member_version,h.department_code,h.department_version,h.counts_as_acquisition_cost,h.category_code,h.currency,h.amount,h.period_start,h.period_end) IS (NEW.staff_member_id,NEW.staff_member_version,NEW.department_code,NEW.department_version,NEW.counts_as_acquisition_cost,NEW.category_code,NEW.currency,NEW.amount,NEW.period_start,NEW.period_end)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- No posting adapter in this slice. Commit 3 must replace this fence with full posting guards.
CREATE TRIGGER billing_staff_payroll_pending_adapter BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('confirmed','voided')
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- Inactive staff may have earned wages; a deleted linked user, teacher backend or retired department cannot create/revise a draft.
CREATE TRIGGER billing_staff_payroll_draft_member BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='draft' AND NOT EXISTS(SELECT 1 FROM staff_members s JOIN departments d ON d.code=s.department_code
 WHERE s.id=NEW.staff_member_id AND s.version=NEW.staff_member_version AND s.teacher_id IS NULL AND d.payroll_backend='staff' AND d.active=1
 AND d.code=NEW.department_code AND d.version=NEW.department_version AND d.expense_category_code=NEW.category_code AND d.counts_as_acquisition_cost=NEW.counts_as_acquisition_cost
 AND (s.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND u.deleted_at IS NULL))
 AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=s.user_id AND t.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_draft_category BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='draft' AND NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND a.code NOT IN ('ads','teacher_pay') AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_draft_date BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='draft' AND NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.period_end<=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- Staff-only refinement of teacher confirmation-time overlap: reserve inclusive periods already in the draft state.
-- Scope is the stable person, never department or currency. Cancellation releases the reservation.
CREATE TRIGGER billing_staff_payroll_overlap BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=NEW.staff_member_id AND h.payroll_id<>NEW.payroll_id AND h.status IN ('draft','confirmed') AND h.period_start<=NEW.period_end AND h.period_end>=NEW.period_start)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
