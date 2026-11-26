-- Phase B, unconfirmed owner policy; money logic reviewed by ChatGPT only.
-- Read-only expectations over authoritative legacy financial facts. No old-table writes.
CREATE VIEW ledger_legacy_invoice_facts AS
SELECT i.id AS source_id,i.currency,i.created_at AS instant,i.total AS amount,i.subtotal AS gross,i.discount_total AS discount,
 CASE WHEN length(i.id)=26 AND substr(i.id,1,1) GLOB '[0-7]' AND i.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*' AND length(i.created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',i.created_at) IS i.created_at AND i.deleted_at IS NULL AND i.status IN ('open','partial','paid')
 AND i.total=i.subtotal-i.discount_total AND i.total>0
 AND NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id AND (l.deleted_at IS NOT NULL OR l.currency<>i.currency))
 AND (NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id) AND NOT EXISTS(SELECT 1 FROM invoice_issuances s WHERE s.invoice_id=i.id)
 OR (i.subtotal=(SELECT SUM(l.amount) FROM invoice_lines l WHERE l.invoice_id=i.id) AND i.discount_total=(SELECT SUM(l.discount_amount) FROM invoice_lines l WHERE l.invoice_id=i.id)))
 AND COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)<=i.total
 AND i.status=CASE WHEN COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)=0 THEN 'open'
 WHEN (SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL)=i.total THEN 'paid' ELSE 'partial' END
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN payments p ON p.id=a.payment_id WHERE a.invoice_id=i.id
 AND (a.deleted_at IS NOT NULL OR p.id IS NULL OR p.deleted_at IS NOT NULL OR p.kind<>'payment' OR p.family_id<>i.family_id OR p.currency<>i.currency OR a.currency<>i.currency))
 THEN 1 ELSE 0 END AS valid
FROM invoices i;
CREATE VIEW ledger_legacy_payment_facts AS
SELECT p.id AS source_id,p.currency,p.paid_at AS instant,p.amount,p.amount AS gross,0 AS discount,
 CASE WHEN length(p.id)=26 AND substr(p.id,1,1) GLOB '[0-7]' AND p.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*' AND length(p.paid_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',p.paid_at) IS p.paid_at AND p.kind='payment' AND p.deleted_at IS NULL
 AND p.amount=(SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN invoices i ON i.id=a.invoice_id WHERE a.payment_id=p.id
 AND (a.deleted_at IS NOT NULL OR i.id IS NULL OR i.deleted_at IS NOT NULL OR i.status NOT IN ('open','partial','paid') OR i.family_id<>p.family_id OR i.currency<>p.currency OR a.currency<>p.currency))
 THEN 1 ELSE 0 END AS valid
FROM payments p;
CREATE VIEW ledger_legacy_refund_facts AS
SELECT r.id AS source_id,r.currency,r.created_at AS instant,r.amount,r.amount AS gross,0 AS discount,
 CASE WHEN length(r.id)=26 AND substr(r.id,1,1) GLOB '[0-7]' AND r.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*' AND length(r.created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at) IS r.created_at
 AND EXISTS(SELECT 1 FROM ledger_legacy_payment_facts p WHERE p.source_id=r.payment_id AND p.valid=1 AND p.currency=r.currency
 AND p.amount>=(SELECT SUM(rr.amount) FROM refunds rr WHERE rr.payment_id=r.payment_id))
 AND EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=r.approval_id AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.amount=r.amount
 AND a.allocations_json=r.allocations_json AND a.idempotency_key_hash=r.idempotency_key_hash AND a.reason_code=r.reason_code AND a.requester_actor=r.created_by AND a.created_by<>r.created_by)
 AND json_type(r.allocations_json)='array' AND json_array_length(r.allocations_json) BETWEEN 1 AND 50
 AND r.amount=(SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(r.allocations_json) j)
 AND (SELECT COUNT(DISTINCT json_extract(j.value,'$.allocation_id')) FROM json_each(r.allocations_json) j)=json_array_length(r.allocations_json)
 AND NOT EXISTS(SELECT 1 FROM json_each(r.allocations_json) j WHERE json_type(j.value,'$.amount') IS NOT 'integer' OR json_extract(j.value,'$.amount')<=0
 OR NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=json_extract(j.value,'$.allocation_id') AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.deleted_at IS NULL
 AND a.amount>=(SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds rr,json_each(rr.allocations_json) x WHERE rr.payment_id=r.payment_id AND json_extract(x.value,'$.allocation_id')=a.id)))
 THEN 1 ELSE 0 END AS valid
FROM refunds r;
-- Keep each fact, expected-line and issue branch non-compound. Only the public
-- compatibility views concatenate independent branches; none is read by another
-- compound view. JSON slot rows avoid compound-select expansion in SQLite/D1.
CREATE VIEW ledger_legacy_documents AS
SELECT 'invoice' AS source_type,'issue' AS posting_kind,* FROM ledger_legacy_invoice_facts
UNION ALL SELECT 'payment' AS source_type,'record' AS posting_kind,* FROM ledger_legacy_payment_facts
UNION ALL SELECT 'refund' AS source_type,'refund' AS posting_kind,* FROM ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_invoice_expected_lines AS
SELECT 'invoice' AS source_type,d.source_id,'issue' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'receivable' WHEN 2 THEN 'tuition' ELSE 'discount' END AS role_code,
 CASE WHEN slot.value IN (2,3) THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN d.amount WHEN slot.value=3 THEN d.discount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit
FROM ledger_legacy_invoice_facts d CROSS JOIN json_each('[1,2,3]') slot
WHERE slot.value<=2 OR d.discount>0;
CREATE VIEW ledger_legacy_payment_expected_lines AS
SELECT 'payment' AS source_type,d.source_id,'record' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'cash' WHEN 2 THEN 'receivable' END AS role_code,
 0 AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('[1,2]') slot;
CREATE VIEW ledger_legacy_refund_expected_lines AS
SELECT 'refund' AS source_type,d.source_id,'refund' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'returns' WHEN 2 THEN 'cash' END AS role_code,
 CASE WHEN slot.value=1 THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.gross ELSE 0 END AS credit
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('[1,2]') slot;
CREATE VIEW ledger_legacy_expected_lines AS
SELECT * FROM ledger_legacy_invoice_expected_lines
UNION ALL SELECT * FROM ledger_legacy_payment_expected_lines
UNION ALL SELECT * FROM ledger_legacy_refund_expected_lines;
CREATE VIEW ledger_legacy_actual_lines AS
SELECT l.entry_id,l.currency,l.debit,l.credit,l.reverses_line_id,
 CASE WHEN l.category_version_id IS NULL THEN a.code ELSE c.code END AS role_code,
 CASE WHEN l.category_version_id IS NULL THEN 0 ELSE 1 END AS is_category,
 CASE WHEN l.category_version_id IS NULL THEN a.id IS NOT NULL
 ELSE h.id IS NOT NULL AND h.account_id=l.account_id AND c.category_type=a.account_type END AS mapping_valid
FROM journal_lines l LEFT JOIN ledger_accounts a ON a.id=l.account_id
LEFT JOIN financial_category_history h ON h.id=l.category_version_id LEFT JOIN financial_categories c ON c.id=h.category_id;
CREATE VIEW ledger_legacy_invoice_issues AS
SELECT 'invoice' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_invoice_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=d.source_id AND j.posting_kind='issue' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='invoice' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'issue' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date NOT IN (date(d.instant,'+2 hours'),date(d.instant,'+3 hours'))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
CREATE VIEW ledger_legacy_payment_issues AS
SELECT 'payment' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.posting_kind='record' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'record' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date NOT IN (date(d.instant,'+2 hours'),date(d.instant,'+3 hours'))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
CREATE VIEW ledger_legacy_refund_issues AS
SELECT 'refund' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.posting_kind='refund' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
 WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
 AND (j.posting_kind<>'refund' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date NOT IN (date(d.instant,'+2 hours'),date(d.instant,'+3 hours'))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))))
 ELSE 0 END;
CREATE VIEW ledger_legacy_journal_counts AS
SELECT j.source_type,j.source_id,SUM(j.status='posted') AS posted_count,SUM(j.status='draft') AS draft_count
FROM journal_entries j GROUP BY j.source_type,j.source_id;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN j.posted_count>0 AND j.source_type NOT IN ('invoice','payment','refund')
 ELSE 0 END;
-- Flat five-branch result; disabled sources are intentionally NOT excluded.
CREATE VIEW ledger_legacy_issues AS
SELECT * FROM ledger_legacy_invoice_issues
UNION ALL SELECT * FROM ledger_legacy_payment_issues
UNION ALL SELECT * FROM ledger_legacy_refund_issues
UNION ALL SELECT * FROM ledger_legacy_journal_issues
UNION ALL SELECT 'allocation',a.id,'invalid_source' FROM payment_allocations a
 WHERE NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=a.payment_id) OR NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=a.invoice_id);
