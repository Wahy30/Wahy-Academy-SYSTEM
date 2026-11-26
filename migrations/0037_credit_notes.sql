-- Phase D1 pilot. Net credit notes and traceable family credit; unconfirmed, owner to confirm.
-- Immutable family references are derived through the source invoice (merge-aware), not duplicated.
CREATE TABLE credit_notes (
 id TEXT PRIMARY KEY NOT NULL, invoice_id TEXT NOT NULL REFERENCES invoices(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 reason_code TEXT NOT NULL CHECK(length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*'),
 idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE INDEX idx_credit_notes_invoice ON credit_notes(invoice_id);
CREATE TABLE credit_note_history (
 id TEXT PRIMARY KEY NOT NULL, note_id TEXT NOT NULL REFERENCES credit_notes(id),
 version INTEGER NOT NULL CHECK(version IN (1,2)), status TEXT NOT NULL CHECK(status IN ('draft','confirmed','cancelled')),
 debt_reduction INTEGER NOT NULL CHECK(typeof(debt_reduction)='integer' AND debt_reduction BETWEEN 0 AND 9007199254740991), credit_amount INTEGER NOT NULL CHECK(typeof(credit_amount)='integer' AND credit_amount BETWEEN 0 AND 9007199254740991),
 journal_id TEXT UNIQUE REFERENCES journal_entries(id), created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 UNIQUE(note_id,version),
 CHECK((status='confirmed' AND version=2 AND journal_id IS NOT NULL) OR (status<>'confirmed' AND journal_id IS NULL AND debt_reduction=0 AND credit_amount=0)),
 CHECK((version=1)=(status='draft'))
);
CREATE TABLE credit_ledger (
 id TEXT PRIMARY KEY NOT NULL, source_type TEXT NOT NULL CHECK(source_type IN ('credit_note','payment_reversal','credit_application','refund')),
 source_id TEXT NOT NULL, origin_id TEXT REFERENCES credit_ledger(id), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN -9007199254740991 AND 9007199254740991 AND amount<>0),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 CHECK((origin_id IS NULL AND amount>0) OR (origin_id IS NOT NULL AND amount<0)), UNIQUE(source_type,source_id,origin_id)
);
CREATE UNIQUE INDEX idx_credit_ledger_origin_source ON credit_ledger(source_type,source_id) WHERE origin_id IS NULL;
CREATE INDEX idx_credit_ledger_consumption ON credit_ledger(origin_id);
CREATE TRIGGER billing_credit_notes_no_update BEFORE UPDATE ON credit_notes
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_notes_no_delete BEFORE DELETE ON credit_notes
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_notes_no_replace BEFORE INSERT ON credit_notes
WHEN EXISTS(SELECT 1 FROM credit_notes r WHERE r.id=NEW.id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_note_history_no_update BEFORE UPDATE ON credit_note_history
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_note_history_no_delete BEFORE DELETE ON credit_note_history
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_note_history_no_replace BEFORE INSERT ON credit_note_history
WHEN EXISTS(SELECT 1 FROM credit_note_history r WHERE r.id=NEW.id OR (r.note_id=NEW.note_id AND r.version=NEW.version) OR r.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_ledger_no_update BEFORE UPDATE ON credit_ledger
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_ledger_no_delete BEFORE DELETE ON credit_ledger
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_ledger_no_replace BEFORE INSERT ON credit_ledger
WHEN EXISTS(SELECT 1 FROM credit_ledger r WHERE r.id=NEW.id OR (r.source_type=NEW.source_type AND r.source_id=NEW.source_id AND r.origin_id IS NEW.origin_id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_note_actor BEFORE INSERT ON credit_notes
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_note_invoice BEFORE INSERT ON credit_notes
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN families f ON f.id=i.family_id WHERE i.id=NEW.invoice_id AND i.status IN ('open','partial','paid') AND i.deleted_at IS NULL AND i.currency=NEW.currency AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_note_managed BEFORE INSERT ON credit_notes
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=i.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_actor BEFORE INSERT ON credit_note_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_transition BEFORE INSERT ON credit_note_history
WHEN NEW.version=2 AND NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=NEW.note_id AND h.version=1 AND h.status='draft')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_invoice BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND i.currency=n.currency AND i.deleted_at IS NULL AND i.status IN ('open','partial','paid'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_live BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id JOIN families f ON f.id=i.family_id WHERE n.id=NEW.note_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_managed BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=i.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_limit BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND n.amount<=i.total-COALESCE((SELECT SUM(n.amount) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_split BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND NEW.debt_reduction+NEW.credit_amount=n.amount AND NEW.debt_reduction=MIN(n.amount,i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_refund BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND EXISTS(SELECT 1 FROM refunds r JOIN json_each(r.allocations_json) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=i.id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_legacy_refund BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND EXISTS(SELECT 1 FROM payments p WHERE p.kind='refund' AND p.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT i.family_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_journal BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN journal_entries j ON j.id=NEW.journal_id WHERE n.id=NEW.note_id AND j.source_type='credit_note' AND j.source_id=n.id AND j.posting_kind='confirm' AND j.status='posted' AND j.currency=n.currency AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_journal_date BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date IN (date(NEW.created_at,'+2 hours'),date(NEW.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_line_count BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>1+(NEW.debt_reduction>0)+(NEW.credit_amount>0)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_returns BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN journal_lines l ON l.entry_id=NEW.journal_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id WHERE n.id=NEW.note_id AND c.code='returns' AND l.currency=n.currency AND l.debit=n.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_receivable BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NEW.debt_reduction>0 AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='receivable' AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.debt_reduction AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_family_credit BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NEW.credit_amount>0 AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='family_credit' AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.credit_amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_history_lot BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND ((NEW.credit_amount>0 AND NOT EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=NEW.note_id WHERE l.source_type='credit_note' AND l.source_id=n.id AND l.origin_id IS NULL AND l.amount=NEW.credit_amount AND l.currency=n.currency)) OR (NEW.status='confirmed' AND NEW.credit_amount=0 AND EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_note' AND l.source_id=NEW.note_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_ledger_actor BEFORE INSERT ON credit_ledger
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_ledger_source BEFORE INSERT ON credit_ledger
WHEN NEW.source_type<>'credit_note' OR NEW.origin_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='draft' WHERE n.id=NEW.source_id AND n.currency=NEW.currency AND NEW.amount<=n.amount AND NOT EXISTS(SELECT 1 FROM credit_note_history x WHERE x.note_id=n.id AND x.version=2))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_invoice_void BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=OLD.id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_guard BEFORE INSERT ON refund_approvals
WHEN EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_guard BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
-- Cash allocation checks use debt settlement, not only historical payments.
DROP TRIGGER billing_allocation_guard;
CREATE TRIGGER billing_allocation_guard BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM payments p JOIN invoices i ON i.id=NEW.invoice_id AND i.family_id=p.family_id AND i.currency=p.currency WHERE p.id=NEW.payment_id AND p.currency=NEW.currency AND p.kind='payment' AND p.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('open','partial') AND NEW.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
CREATE TRIGGER billing_allocation_payment_limit BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=NEW.payment_id AND NEW.amount<=p.amount-COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL),0))
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
CREATE TRIGGER billing_allocation_invoice_limit BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.amount<=i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)))
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
CREATE TRIGGER billing_allocation_invoice_status BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.invoice_status_after=CASE WHEN NEW.amount=i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)) THEN 'paid' ELSE 'partial' END)
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
CREATE VIEW credit_balance_lots AS
SELECT l.id,l.source_type,l.source_id,i.family_id,l.currency,l.amount AS original_amount,l.amount-COALESCE((SELECT SUM(-x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0) AS balance
FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed'
WHERE l.source_type='credit_note' AND l.origin_id IS NULL;
DROP VIEW ledger_legacy_invoice_facts;
CREATE VIEW ledger_legacy_invoice_facts AS
SELECT i.id AS source_id,i.currency,i.created_at AS instant,i.total AS amount,i.subtotal AS gross,i.discount_total AS discount,
 CASE
 WHEN (length(i.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(i.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (i.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(i.created_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',i.created_at) IS i.created_at) IS NOT TRUE THEN 0
 WHEN (i.deleted_at IS NULL) IS NOT TRUE THEN 0
 WHEN ((i.status IN ('open','partial','paid') OR (i.status='void' AND EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_state t ON t.draft_id=h.draft_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=h.invoice_id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted' WHERE h.invoice_id=i.id AND h.status='confirmed' AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id))))) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_state t ON t.draft_id=h.draft_id JOIN invoice_drafts d ON d.id=h.draft_id WHERE h.invoice_id=i.id
 AND (d.family_id<>i.family_id OR d.currency<>i.currency OR d.period_start<>i.period_start OR d.period_end<>i.period_end OR d.due_date<>i.due_date OR d.subtotal<>i.subtotal OR d.discount_total<>i.discount_total OR d.total<>i.total
 OR (t.status IN ('voided','returned') AND i.status<>'void')))) IS NOT TRUE THEN 0
 WHEN (i.total=i.subtotal-i.discount_total) IS NOT TRUE THEN 0
 WHEN (i.total>0) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id AND (l.deleted_at IS NOT NULL OR l.currency<>i.currency))) IS NOT TRUE THEN 0
 WHEN ((NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id) AND NOT EXISTS(SELECT 1 FROM invoice_issuances s WHERE s.invoice_id=i.id)
 OR (i.subtotal=(SELECT SUM(l.amount) FROM invoice_lines l WHERE l.invoice_id=i.id) AND i.discount_total=(SELECT SUM(l.discount_amount) FROM invoice_lines l WHERE l.invoice_id=i.id)))) IS NOT TRUE THEN 0
 WHEN ((COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))<=i.total) IS NOT TRUE THEN 0
 WHEN ((i.status='void' OR i.status=CASE WHEN (COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))=0 THEN 'open'
 WHEN (COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))=i.total THEN 'paid' ELSE 'partial' END)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN payments p ON p.id=a.payment_id WHERE a.invoice_id=i.id
 AND (a.deleted_at IS NOT NULL OR p.id IS NULL OR p.deleted_at IS NOT NULL OR p.kind<>'payment' OR p.family_id<>i.family_id OR p.currency<>i.currency OR a.currency<>i.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM invoices i;
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  WHEN 'credit_note' THEN NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=j.source_id AND h.status='confirmed')
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN j.posted_count>0 AND j.source_type NOT IN ('invoice','payment','refund','credit_note') AND NOT (j.source_type='journal_reversal' AND j.posted_count=1 AND EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id)))
 ELSE 0 END;

DROP VIEW ledger_legacy_issues;
CREATE VIEW ledger_legacy_issues AS
SELECT * FROM ledger_legacy_invoice_issues
UNION ALL SELECT * FROM ledger_legacy_payment_issues
UNION ALL SELECT * FROM ledger_legacy_refund_issues
UNION ALL SELECT * FROM ledger_legacy_journal_issues
UNION ALL SELECT 'allocation',a.id,'invalid_source' FROM payment_allocations a
 WHERE NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=a.payment_id) OR NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=a.invoice_id)
UNION ALL SELECT 'credit_note',n.id,issue.value FROM credit_notes n CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_note' AND l.source_id=n.id AND NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND h.credit_amount=l.amount))
 WHEN 'missing' THEN EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=h.journal_id AND j.status='posted'))
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=h.journal_id AND j.source_type='credit_note' AND j.source_id=n.id AND j.currency=n.currency AND j.posting_kind='confirm'))
 ELSE 0 END;
-- Once a note confirms, its original allocation facts must not be silently removed.
CREATE TRIGGER billing_credit_allocation_no_update BEFORE UPDATE ON payment_allocations
WHEN EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=OLD.invoice_id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_allocation_no_delete BEFORE DELETE ON payment_allocations
WHEN EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=OLD.invoice_id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_allocation_no_replace BEFORE INSERT ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE h.status='confirmed' AND (a.id=NEW.id OR (a.payment_id=NEW.payment_id AND a.invoice_id=NEW.invoice_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_note_create_limit BEFORE INSERT ON credit_notes
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.amount<=i.total-COALESCE((SELECT SUM(n.amount) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
