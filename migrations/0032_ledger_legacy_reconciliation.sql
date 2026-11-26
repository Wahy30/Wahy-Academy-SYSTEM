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
CREATE VIEW ledger_legacy_documents AS
SELECT 'invoice' AS source_type,'issue' AS posting_kind,* FROM ledger_legacy_invoice_facts
UNION ALL SELECT 'payment','record',* FROM ledger_legacy_payment_facts
UNION ALL SELECT 'refund','refund',* FROM ledger_legacy_refund_facts;
-- Stable semantic categories; historical mapping versions remain valid after owner remaps.
CREATE VIEW ledger_legacy_expected_lines AS
SELECT d.source_type,d.source_id,d.posting_kind,d.currency,
 CASE slot.n WHEN 1 THEN CASE d.source_type WHEN 'invoice' THEN 'receivable' WHEN 'payment' THEN 'cash' ELSE 'returns' END
 WHEN 2 THEN CASE d.source_type WHEN 'invoice' THEN 'tuition' WHEN 'payment' THEN 'receivable' ELSE 'cash' END ELSE 'discount' END AS role_code,
 CASE WHEN d.source_type='refund' AND slot.n=1 OR d.source_type='invoice' AND slot.n IN (2,3) THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.n=1 THEN d.amount WHEN slot.n=3 THEN d.discount ELSE 0 END AS debit,
 CASE WHEN slot.n=2 THEN d.gross ELSE 0 END AS credit
FROM ledger_legacy_documents d CROSS JOIN (SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3) slot
WHERE slot.n<=2 OR (d.source_type='invoice' AND d.discount>0);
CREATE VIEW ledger_legacy_actual_lines AS
SELECT l.entry_id,l.currency,l.debit,l.credit,l.reverses_line_id,
 CASE WHEN l.category_version_id IS NULL THEN a.code ELSE c.code END AS role_code,
 CASE WHEN l.category_version_id IS NULL THEN 0 ELSE 1 END AS is_category,
 CASE WHEN l.category_version_id IS NULL THEN a.id IS NOT NULL
 ELSE h.id IS NOT NULL AND h.account_id=l.account_id AND c.category_type=a.account_type END AS mapping_valid
FROM journal_lines l LEFT JOIN ledger_accounts a ON a.id=l.account_id
LEFT JOIN financial_category_history h ON h.id=l.category_version_id LEFT JOIN financial_categories c ON c.id=h.category_id;
-- A single row per source/issue. Disabled sources are intentionally NOT excluded.
CREATE VIEW ledger_legacy_issues AS
SELECT source_type,source_id,'invalid_source' AS issue FROM ledger_legacy_documents WHERE valid<>1
UNION ALL SELECT d.source_type,d.source_id,'missing' FROM ledger_legacy_documents d
 WHERE NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type=d.source_type AND j.source_id=d.source_id AND j.posting_kind=d.posting_kind AND j.status='posted')
UNION ALL SELECT j.source_type,j.source_id,'duplicate' FROM journal_entries j WHERE j.status='posted' AND j.source_type IN ('invoice','payment','refund')
 GROUP BY j.source_type,j.source_id HAVING COUNT(*)>1
UNION ALL SELECT j.source_type,j.source_id,'orphan' FROM journal_entries j WHERE j.status='posted' AND j.source_type IN ('invoice','payment','refund')
 AND NOT EXISTS(SELECT 1 FROM ledger_legacy_documents d WHERE d.source_type=j.source_type AND d.source_id=j.source_id) GROUP BY j.source_type,j.source_id
UNION ALL SELECT j.source_type,j.source_id,'amount_mismatch' FROM journal_entries j JOIN ledger_legacy_documents d ON d.source_type=j.source_type AND d.source_id=j.source_id
 WHERE j.status='posted' AND (j.posting_kind<>d.posting_kind OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date NOT IN (date(d.instant,'+2 hours'),date(d.instant,'+3 hours'))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_expected_lines e WHERE e.source_type=d.source_type AND e.source_id=d.source_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_expected_lines e WHERE e.source_type=d.source_type AND e.source_id=d.source_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)))
 GROUP BY j.source_type,j.source_id
UNION ALL SELECT j.source_type,j.source_id,'unposted_draft' FROM journal_entries j WHERE j.status='draft' GROUP BY j.source_type,j.source_id
UNION ALL SELECT j.source_type,j.source_id,'unsupported_source' FROM journal_entries j WHERE j.status='posted' AND j.source_type NOT IN ('invoice','payment','refund') GROUP BY j.source_type,j.source_id
UNION ALL SELECT 'allocation',a.id,'invalid_source' FROM payment_allocations a
 WHERE NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=a.payment_id) OR NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=a.invoice_id);
