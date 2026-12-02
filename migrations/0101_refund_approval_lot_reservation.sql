-- QA-I32: a pending refund approval must reserve its credit lot. Before this, the balance
-- trigger only looked at recorded consumption, so a 500 lot accepted pending approvals for
-- 500 and 1. Now the approval-time balance check also subtracts approvals that are still
-- pending (not yet used by a refund, not cancelled). A used approval has already reduced the
-- lot through its credit_ledger consumption row, so it is never double counted.
DROP TRIGGER billing_credit_refund_approvals_balance;
CREATE TRIGGER billing_credit_refund_approvals_balance BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.credit_lot_id AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)-COALESCE((SELECT SUM(a.amount) FROM refund_approvals a WHERE a.credit_lot_id=l.id AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)),0))>=NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
