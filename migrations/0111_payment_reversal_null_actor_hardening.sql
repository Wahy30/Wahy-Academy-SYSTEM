-- A1 (lead from the untrusted 0107-0110 bypass review; verified at the tip with a failing
-- test before this fix): payments.created_by has been nullable
-- since 0022 and no trigger guards it, so billing_payment_reversal_distinct_actor never fires
-- when the original recorder is unknown (NULL = NULL is never true in SQLite).
-- Fail closed like every other money guard: a reversal aborts when the reversing actor is
-- unknown, when the payment's recorder is unknown, or when both are the same person.

DROP TRIGGER billing_payment_reversal_distinct_actor;

CREATE TRIGGER billing_payment_reversal_distinct_actor BEFORE INSERT ON payment_reversals
BEGIN
  SELECT RAISE(ABORT,'billing_payment_reversal_distinct_actor')
  WHERE NEW.created_by IS NULL
     OR length(trim(NEW.created_by))=0
     OR (SELECT p.created_by FROM payments p WHERE p.id=NEW.payment_id) IS NULL
     OR length(trim((SELECT p.created_by FROM payments p WHERE p.id=NEW.payment_id)))=0
     OR NEW.created_by=(SELECT p.created_by FROM payments p WHERE p.id=NEW.payment_id);
END;
