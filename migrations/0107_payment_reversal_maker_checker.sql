-- t21 inherited finding: the reversing actor was never compared with the original recorder.
-- A payment recorder could reverse their own payment (cash out, invoice reopened) with no second person.
-- Fail closed at the database: same-actor inserts abort, and every reversal carries a written reason.
-- The sole-owner exception stays OFF in application code (SOLE_OWNER_SELF_APPROVAL=false) until Ahmed
-- confirms it as a rule; this trigger deliberately has no exception path.

ALTER TABLE payment_reversals ADD COLUMN reversal_reason TEXT;

CREATE TRIGGER billing_payment_reversal_distinct_actor BEFORE INSERT ON payment_reversals
BEGIN
  SELECT RAISE(ABORT,'billing_payment_reversal_distinct_actor')
  WHERE NEW.created_by=(SELECT p.created_by FROM payments p WHERE p.id=NEW.payment_id);
END;

CREATE TRIGGER billing_payment_reversal_reason BEFORE INSERT ON payment_reversals
BEGIN
  SELECT RAISE(ABORT,'billing_payment_reversal_reason')
  WHERE NEW.reversal_reason IS NULL OR length(trim(NEW.reversal_reason))<8;
END;
