-- AUD-001: an actual invoice's reversal may not post with live settlement dependencies.
-- Match the existing managed unpaid correction rule (0035/0038); sealed full payment reversals are allowed.
-- Do not rewrite historical rows or reject read-only replay of a previously posted reversal.
-- Raw pilot journals without an actual invoice are outside this source-specific guard.
CREATE TRIGGER billing_invoice_reverse_dependencies_insert BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(
 SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id
 WHERE j.id=NEW.reversal_of AND j.source_type='invoice'
 AND (i.status<>'open' OR i.deleted_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))
  OR EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed')
  OR EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=i.id)))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
-- Also check at finalize: a raw draft may have been created before a payment/credit was recorded.
CREATE TRIGGER billing_invoice_reverse_dependencies_finalize BEFORE UPDATE ON journal_entries
WHEN OLD.status='draft' AND NEW.status='posted' AND NEW.reversal_of IS NOT NULL AND EXISTS(
 SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id
 WHERE j.id=NEW.reversal_of AND j.source_type='invoice'
 AND (i.status<>'open' OR i.deleted_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))
  OR EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed')
  OR EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=i.id)))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
