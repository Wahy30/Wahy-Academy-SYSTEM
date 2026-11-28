-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- reviewed by ChatGPT only, not an independent human review
-- AC-05: retain the rejection except for reviewed cash corrections against debt-only notes.
-- Gemini review 2026-11-28: consider only active allocations (a.deleted_at IS NULL), matching reversePayment line-level checks.
DROP TRIGGER billing_payment_reversal_credited;
CREATE TRIGGER billing_payment_reversal_credited BEFORE INSERT ON payment_reversals
WHEN EXISTS(
  SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id
  WHERE a.payment_id=NEW.payment_id AND a.deleted_at IS NULL AND h.status='confirmed'
  AND (NEW.mode<>'cash_correction' OR NEW.reason_code<>'correction' OR h.credit_amount<>0 OR h.debt_reduction<>n.amount)
)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
