-- R2-05: compare current allocations to existing append-only creation audit facts.
-- Do not bless current historical rows with a newly fabricated snapshot. Imports with no creation audit remain A06.
CREATE INDEX idx_billing_allocation_create_audit_payment ON audit_log(json_extract(CASE WHEN json_valid(after_json) THEN after_json ELSE '{}' END,'$.payment_id'))
 WHERE entity='payment_allocations' AND action='create';
CREATE VIEW ledger_payment_allocation_audit_issues AS
SELECT p.id AS source_id FROM payments p
WHERE (EXISTS(SELECT 1 FROM audit_log a WHERE a.entity='payments' AND a.entity_id=p.id AND a.action='create')
 OR EXISTS(SELECT 1 FROM audit_log a WHERE a.entity='payment_allocations' AND a.action='create' AND json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.payment_id')=p.id))
AND (
 (SELECT COUNT(*) FROM audit_log a WHERE a.entity='payment_allocations' AND a.action='create' AND json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.payment_id')=p.id)
 IS NOT (SELECT COUNT(*) FROM payment_allocations l WHERE l.payment_id=p.id AND l.deleted_at IS NULL)
 OR EXISTS(SELECT 1 FROM audit_log a WHERE a.entity='payment_allocations' AND a.action='create' AND json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.payment_id')=p.id
 AND NOT EXISTS(SELECT 1 FROM payment_allocations l WHERE l.id=a.entity_id AND l.payment_id=p.id AND l.deleted_at IS NULL
 AND l.invoice_id IS json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.invoice_id') AND l.currency IS json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.currency') AND l.amount IS json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.amount') AND l.invoice_status_after IS json_extract(CASE WHEN json_valid(a.after_json) THEN a.after_json ELSE '{}' END,'$.invoice_status_after')))
);
DROP VIEW ledger_legacy_payment_issues;
CREATE VIEW ledger_legacy_payment_issues AS
SELECT 'payment' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR EXISTS(SELECT 1 FROM ledger_payment_allocation_audit_issues a WHERE a.source_id=d.source_id) OR NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.posting_kind='record' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'record' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
