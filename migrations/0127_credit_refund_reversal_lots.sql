-- Cash refund of family credit left by a reversed payment (a voided paid invoice). Additive: only the two lot checks and the two "payment already reversed" guards
-- on refund_approvals and refunds are replaced so a credit lot made by a to_credit payment reversal of the SAME payment is accepted. Every other guard (balance, single
-- allocation, journal, consumption, two-person rule in the app) is unchanged. Forward-only.
DROP TRIGGER billing_credit_refund_approvals_reversed;
CREATE TRIGGER billing_credit_refund_approvals_reversed BEFORE INSERT ON refund_approvals
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
 AND NOT (NEW.credit_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND r.payment_id=NEW.payment_id AND r.mode='to_credit'))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_credit_refunds_reversed;
CREATE TRIGGER billing_credit_refunds_reversed BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
 AND NOT (NEW.credit_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND r.payment_id=NEW.payment_id AND r.mode='to_credit'))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_credit_refund_approvals_lot;
CREATE TRIGGER billing_credit_refund_approvals_lot BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT (
 EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
 OR EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND l.currency=NEW.currency AND r.amount=l.amount AND r.mode='to_credit' AND r.payment_id=NEW.payment_id AND NOT EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j WHERE NOT EXISTS(SELECT 1 FROM payment_allocation_reversals x WHERE x.reversal_id=r.id AND x.allocation_id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END))))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_credit_refunds_lot;
CREATE TRIGGER billing_credit_refunds_lot BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT (
 EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
 OR EXISTS(SELECT 1 FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.id=NEW.credit_lot_id AND l.source_type='payment_reversal' AND l.origin_id IS NULL AND l.currency=NEW.currency AND r.amount=l.amount AND r.mode='to_credit' AND r.payment_id=NEW.payment_id AND NOT EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j WHERE NOT EXISTS(SELECT 1 FROM payment_allocation_reversals x WHERE x.reversal_id=r.id AND x.allocation_id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END))))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
