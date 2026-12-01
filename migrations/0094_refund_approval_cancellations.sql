-- M28 (QA-I18): an approval that names the wrong recorder can be cancelled before any refund uses it.
-- Additive and append-only: approvals and refunds are never edited; a cancellation row blocks recording.
CREATE TABLE refund_approval_cancellations (
  approval_id TEXT PRIMARY KEY NOT NULL REFERENCES refund_approvals(id),
  reason TEXT NOT NULL CHECK(typeof(reason)='text' AND length(reason) BETWEEN 3 AND 200),
  cancelled_by TEXT NOT NULL,
  cancelled_at TEXT NOT NULL
);
CREATE TRIGGER billing_refund_cancel_no_update BEFORE UPDATE ON refund_approval_cancellations
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_cancel_no_delete BEFORE DELETE ON refund_approval_cancellations
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
CREATE TRIGGER billing_refund_cancel_used BEFORE INSERT ON refund_approval_cancellations
WHEN EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=NEW.approval_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_refund_on_cancelled BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=NEW.approval_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- Gemini module 5 review: INSERT OR REPLACE bypasses no_update/no_delete on D1 (REPLACE deletes fire no triggers). Pin one cancel row per approval.
CREATE TRIGGER billing_refund_cancel_no_replace BEFORE INSERT ON refund_approval_cancellations
WHEN EXISTS(SELECT 1 FROM refund_approval_cancellations x WHERE x.approval_id=NEW.approval_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
