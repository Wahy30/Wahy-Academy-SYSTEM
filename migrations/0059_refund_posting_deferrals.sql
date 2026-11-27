-- R2-06: immutable evidence for authorized historical unlinked refund deferral.
-- Unconfirmed by owner, accountant review needed before production.
CREATE TABLE refund_posting_deferrals (
 id TEXT PRIMARY KEY NOT NULL,
 refund_id TEXT NOT NULL UNIQUE REFERENCES refunds(id),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id),
 original_date TEXT NOT NULL CHECK(date(original_date,'+0 days') IS original_date),
 posting_date TEXT NOT NULL CHECK(date(posting_date,'+0 days') IS posting_date AND substr(posting_date,9,2)='01' AND substr(posting_date,1,7)>substr(original_date,1,7)),
 reason_code TEXT NOT NULL CHECK(reason_code='closed_period_late_refund'),
 period_lock_action_id TEXT REFERENCES period_lock_actions(id),
 created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
 created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE INDEX idx_refund_deferral_lock_action ON refund_posting_deferrals(period_lock_action_id);
CREATE TRIGGER billing_refund_deferral_no_update BEFORE UPDATE ON refund_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_immutable'); END;
CREATE TRIGGER billing_refund_deferral_no_delete BEFORE DELETE ON refund_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_immutable'); END;
CREATE TRIGGER billing_refund_deferral_no_replace BEFORE INSERT ON refund_posting_deferrals
WHEN EXISTS(SELECT 1 FROM refund_posting_deferrals d WHERE d.id=NEW.id OR d.refund_id=NEW.refund_id OR d.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
CREATE TRIGGER billing_refund_deferral_source BEFORE INSERT ON refund_posting_deferrals
WHEN NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_entries j ON j.id=NEW.journal_id JOIN users u ON 'user:'||u.id=NEW.created_by
 WHERE r.id=NEW.refund_id AND r.credit_lot_id IS NULL AND r.created_at<=NEW.created_at AND NEW.original_date=(SELECT date(r.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE r.created_at>=c.start_utc AND r.created_at<c.end_utc)
 AND j.source_type='refund' AND j.source_id=r.id AND j.posting_kind='refund' AND j.status='posted' AND j.currency=r.currency AND j.reversal_of IS NULL AND j.posting_date=NEW.posting_date AND j.created_at=NEW.created_at AND j.created_by=NEW.created_by
 AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
CREATE TRIGGER billing_refund_deferral_period BEFORE INSERT ON refund_posting_deferrals
WHEN (SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) IS NULL OR NEW.posting_date>(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NEW.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(NEW.original_date,1,7) ORDER BY a.version DESC LIMIT 1)
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR (SELECT COUNT(*) FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.original_date,1,7) AND l.period<substr(NEW.posting_date,1,7))<>((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER))
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
CREATE TRIGGER billing_refund_deferral_lines BEFORE INSERT ON refund_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
 OR NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN ledger_accounts a ON a.id=l.account_id WHERE r.id=NEW.refund_id AND l.currency=r.currency AND a.code='cash' AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=r.amount)
 OR NOT EXISTS(SELECT 1 FROM refunds r JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id AND a.account_type=c.category_type WHERE r.id=NEW.refund_id AND l.currency=r.currency AND c.code='returns' AND c.category_type='contra_revenue' AND l.reverses_line_id IS NULL AND l.debit=r.amount AND l.credit=0)
BEGIN SELECT RAISE(ABORT,'billing_refund_deferral_conflict'); END;
-- New active unlinked refunds must have their exact source journal staged first. Current recording day is not a separate backdatable effective date.
CREATE TRIGGER billing_refund_active_journal BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NULL AND EXISTS(SELECT 1 FROM financial_source_types WHERE code='refund' AND active=1) AND NOT EXISTS(
 SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted' AND j.currency=NEW.currency AND j.reversal_of IS NULL
 AND j.created_at=NEW.created_at AND j.created_by=NEW.created_by
 AND j.posting_date=(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc)
 AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(j.posting_date,1,7))
 AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)=2
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=j.id AND l.currency=NEW.currency AND a.code='cash' AND a.account_type='asset' AND l.category_version_id IS NULL AND l.reverses_line_id IS NULL AND l.debit=0 AND l.credit=NEW.amount)
 AND EXISTS(SELECT 1 FROM journal_lines l JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id JOIN ledger_accounts a ON a.id=h.account_id AND a.account_type=c.category_type WHERE l.entry_id=j.id AND l.currency=NEW.currency AND c.code='returns' AND c.category_type='contra_revenue' AND l.reverses_line_id IS NULL AND l.debit=NEW.amount AND l.credit=0))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE VIEW ledger_refund_posting_dates AS
SELECT r.id AS source_id,(SELECT date(r.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE r.created_at>=c.start_utc AND r.created_at<c.end_utc) AS original_date,COALESCE(d.posting_date,(SELECT date(r.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE r.created_at>=c.start_utc AND r.created_at<c.end_utc)) AS posting_date,d.id AS deferral_id,d.journal_id AS deferred_journal_id,
 CASE WHEN d.id IS NULL THEN 1 WHEN r.credit_lot_id IS NULL AND d.original_date IS (SELECT date(r.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE r.created_at>=c.start_utc AND r.created_at<c.end_utc) AND d.reason_code='closed_period_late_refund'
 AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=d.journal_id AND j.source_type='refund' AND j.source_id=r.id AND j.posting_kind='refund' AND j.status='posted' AND j.posting_date=d.posting_date AND j.currency=r.currency AND j.reversal_of IS NULL AND j.created_at=d.created_at AND j.created_by=d.created_by)
 AND ((d.period_lock_action_id IS NULL AND EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(d.original_date,1,7))) OR EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=d.period_lock_action_id AND a.period=substr(d.original_date,1,7) AND a.action='close')) THEN 1 ELSE 0 END AS valid
FROM refunds r LEFT JOIN refund_posting_deferrals d ON d.refund_id=r.id;
DROP VIEW ledger_legacy_refund_issues;
CREATE VIEW ledger_legacy_refund_issues AS
SELECT 'refund' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.posting_kind='refund' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'refund' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
