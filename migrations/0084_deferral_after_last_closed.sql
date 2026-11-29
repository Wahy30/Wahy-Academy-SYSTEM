-- Ahmed, 29 Nov 2026 (closed months stay untouched): DB parity with the generalized deferralDay.
-- A late entry posts on the first day of the month right after the LAST closed month at or after its real date,
-- not the first open month, so a reopened month that sits before a closed month never takes a late posting.
-- Only the 'every month in between is closed' clause changes; every other condition is copied unchanged.
DROP TRIGGER billing_payment_deferral_period;
CREATE TRIGGER billing_payment_deferral_period BEFORE INSERT ON payment_posting_deferrals
WHEN (SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) IS NULL OR NEW.posting_date>(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NEW.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(NEW.original_date,1,7) ORDER BY a.version DESC LIMIT 1)
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR substr(NEW.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.original_date,1,7))
BEGIN SELECT RAISE(ABORT,'billing_payment_deferral_conflict'); END;
DROP TRIGGER billing_expense_deferral_first_open;
CREATE TRIGGER billing_expense_deferral_first_open BEFORE INSERT ON expense_history
WHEN NEW.status='confirmed' AND NEW.reason_code IS NOT NULL AND (substr(NEW.posting_date,9,2) IS NOT '01' OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.expense_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.expense_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.posting_date<=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR substr(NEW.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.expense_date,1,7)))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
DROP TRIGGER billing_payroll_deferral_first_open;
CREATE TRIGGER billing_payroll_deferral_first_open BEFORE INSERT ON payroll_history
WHEN NEW.status='confirmed' AND NEW.reason_code IS NOT NULL AND (substr(NEW.posting_date,9,2) IS NOT '01' OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.period_end,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.period_end,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.posting_date<=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR substr(NEW.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.period_end,1,7)))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
DROP TRIGGER billing_ad_spend_deferral_first_open;
CREATE TRIGGER billing_ad_spend_deferral_first_open BEFORE INSERT ON ad_spend_postings
WHEN NEW.reason_code IS NOT NULL AND (substr(NEW.posting_date,9,2) IS NOT '01' OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr((SELECT e.day FROM ad_spend_entries e WHERE e.id=NEW.id),1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr((SELECT e.day FROM ad_spend_entries e WHERE e.id=NEW.id),6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NOT EXISTS(SELECT 1 FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc AND NEW.posting_date<=date(NEW.created_at,printf('%+d minutes',c.offset_minutes)))
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR substr(NEW.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr((SELECT e.day FROM ad_spend_entries e WHERE e.id=NEW.id),1,7)))
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
DROP TRIGGER billing_refund_deferral_period;
CREATE TRIGGER billing_refund_deferral_period BEFORE INSERT ON refund_posting_deferrals
WHEN (SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) IS NULL OR NEW.posting_date>(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NEW.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(NEW.original_date,1,7) ORDER BY a.version DESC LIMIT 1)
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR substr(NEW.posting_date,1,7) IS NOT (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.original_date,1,7))
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
