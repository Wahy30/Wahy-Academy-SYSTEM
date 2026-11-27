-- AUD-002b-e: exact Cairo day for correction and void insert guards; use the versioned calendar from 0049.
-- No historical rewrites, changes to explicit deferral or period locks. Missing coverage fails closed.
-- Money logic reviewed by ChatGPT only, not an independent human review.

DROP TRIGGER billing_credit_history_journal_date;
CREATE TRIGGER billing_credit_history_journal_date BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;

DROP TRIGGER billing_payment_reversal_journal_date;
CREATE TRIGGER billing_payment_reversal_journal_date BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;

DROP TRIGGER billing_credit_application_date;
CREATE TRIGGER billing_credit_application_date BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;

DROP TRIGGER billing_credit_refunds_journal;
CREATE TRIGGER billing_credit_refunds_journal BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted') AND j.currency=NEW.currency AND j.reversal_of IS NULL AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;

DROP TRIGGER billing_expense_void_date;
CREATE TRIGGER billing_expense_void_date BEFORE INSERT ON expense_history
WHEN NEW.status='voided' AND NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.posting_date=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;

DROP TRIGGER billing_payroll_void_date;
CREATE TRIGGER billing_payroll_void_date BEFORE INSERT ON payroll_history
WHEN NEW.status='voided' AND NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.posting_date=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
