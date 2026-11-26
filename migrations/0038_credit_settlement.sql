-- Phase D2 pilot. Payment corrections, explicit credit applications and linked two-person refunds.
-- Unconfirmed policies; money logic reviewed by ChatGPT only, not an independent human review.
CREATE TABLE payment_reversals (
 id TEXT PRIMARY KEY NOT NULL, payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 mode TEXT NOT NULL CHECK(mode IN ('cash_correction','to_credit')),
 reason_code TEXT NOT NULL CHECK(length(reason_code) BETWEEN 1 AND 64 AND reason_code NOT GLOB '*[^a-z0-9_]*'),
 original_journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id), journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id),
 idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'), created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE TABLE payment_allocation_reversals (
 id TEXT PRIMARY KEY NOT NULL, reversal_id TEXT NOT NULL REFERENCES payment_reversals(id),
 allocation_id TEXT NOT NULL UNIQUE REFERENCES payment_allocations(id), amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
 currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')), created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX idx_payment_allocation_reversals_parent ON payment_allocation_reversals(reversal_id);
-- Seal requires all exact allocation inverses and the optional credit origin; only sealed reversals affect settlement.
CREATE TABLE payment_reversal_receipts (
 id TEXT PRIMARY KEY NOT NULL REFERENCES payment_reversals(id), created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE credit_applications (
 id TEXT PRIMARY KEY NOT NULL, origin_id TEXT NOT NULL REFERENCES credit_ledger(id), invoice_id TEXT NOT NULL REFERENCES invoices(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id), idempotency_key_hash TEXT NOT NULL UNIQUE CHECK(length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE INDEX idx_credit_applications_invoice ON credit_applications(invoice_id);
ALTER TABLE refund_approvals ADD COLUMN credit_lot_id TEXT REFERENCES credit_ledger(id);
ALTER TABLE refunds ADD COLUMN credit_lot_id TEXT REFERENCES credit_ledger(id);
CREATE TRIGGER billing_payment_reversals_no_update BEFORE UPDATE ON payment_reversals
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversals_no_delete BEFORE DELETE ON payment_reversals
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversals_no_replace BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.id OR r.payment_id=NEW.payment_id OR r.idempotency_key_hash=NEW.idempotency_key_hash OR r.journal_id=NEW.journal_id OR r.original_journal_id=NEW.original_journal_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_allocation_reversals_no_update BEFORE UPDATE ON payment_allocation_reversals
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_allocation_reversals_no_delete BEFORE DELETE ON payment_allocation_reversals
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_allocation_reversals_no_replace BEFORE INSERT ON payment_allocation_reversals
WHEN EXISTS(SELECT 1 FROM payment_allocation_reversals r WHERE r.id=NEW.id OR r.allocation_id=NEW.allocation_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipts_no_update BEFORE UPDATE ON payment_reversal_receipts
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversal_receipts_no_delete BEFORE DELETE ON payment_reversal_receipts
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversal_receipts_no_replace BEFORE INSERT ON payment_reversal_receipts
WHEN EXISTS(SELECT 1 FROM payment_reversal_receipts r WHERE r.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_applications_no_update BEFORE UPDATE ON credit_applications
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_applications_no_delete BEFORE DELETE ON credit_applications
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_applications_no_replace BEFORE INSERT ON credit_applications
WHEN EXISTS(SELECT 1 FROM credit_applications r WHERE r.id=NEW.id OR r.journal_id=NEW.journal_id OR r.idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversals_actor BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_allocation_reversals_actor BEFORE INSERT ON payment_allocation_reversals
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipts_actor BEFORE INSERT ON payment_reversal_receipts
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_applications_actor BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_payment BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=NEW.payment_id AND p.kind='payment' AND p.deleted_at IS NULL AND p.amount=NEW.amount AND p.currency=NEW.currency AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_refunded BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=NEW.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_legacy_refund BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payments p WHERE p.kind='refund' AND p.family_id IN (WITH RECURSIVE lineage(id) AS (SELECT family_id FROM payments WHERE id=NEW.payment_id UNION SELECT f.id FROM families f JOIN lineage l ON f.merged_into_id=l.id) SELECT id FROM lineage))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_allocated BEFORE INSERT ON payment_reversals
WHEN NEW.amount IS NOT (SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=NEW.payment_id AND a.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_invoice BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payment_allocations a WHERE a.payment_id=NEW.payment_id AND NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=a.invoice_id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history t WHERE t.draft_id=h.draft_id AND t.version=3)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_allocations_live BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payment_allocations a JOIN invoices i ON i.id=a.invoice_id JOIN payments p ON p.id=a.payment_id WHERE a.payment_id=NEW.payment_id AND (a.deleted_at IS NOT NULL OR i.deleted_at IS NOT NULL OR i.status NOT IN ('open','partial','paid') OR i.family_id<>p.family_id OR a.currency<>p.currency OR i.currency<>p.currency))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_credited BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=NEW.payment_id AND h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_applied BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_applications c ON c.invoice_id=a.invoice_id WHERE a.payment_id=NEW.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_original BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.original_journal_id AND j.source_type='payment' AND j.source_id=NEW.payment_id AND j.posting_kind='record' AND j.status='posted' AND j.currency=NEW.currency AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_original_unique BEFORE INSERT ON payment_reversals
WHEN (SELECT COUNT(*) FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=NEW.payment_id)<>1 OR EXISTS(SELECT 1 FROM journal_entries j WHERE j.reversal_of=NEW.original_journal_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_original_period BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.original_journal_id AND COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(j.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(j.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_journal BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.source_type='payment_reversal' AND j.source_id=NEW.id AND j.posting_kind=NEW.mode AND j.status='posted' AND j.currency=NEW.currency AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_journal_date BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date IN (date(NEW.created_at,'+2 hours'),date(NEW.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_journal_period BEFORE INSERT ON payment_reversals
WHEN EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(j.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(j.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_journal_count BEFORE INSERT ON payment_reversals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.original_journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_original_cash BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.original_journal_id AND a.code='cash' AND l.category_version_id IS NULL AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_original_receivable BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.original_journal_id AND a.code='receivable' AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receivable BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='receivable' AND l.category_version_id IS NULL AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_counterpart BEFORE INSERT ON payment_reversals
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code=(CASE NEW.mode WHEN 'to_credit' THEN 'family_credit' ELSE 'cash' END) AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_allocation BEFORE INSERT ON payment_allocation_reversals
WHEN NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_allocations a ON a.payment_id=r.payment_id WHERE r.id=NEW.reversal_id AND a.id=NEW.allocation_id AND a.amount=NEW.amount AND a.currency=NEW.currency AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=r.id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_amount BEFORE INSERT ON payment_reversal_receipts
WHEN NOT EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.id AND r.amount=(SELECT SUM(a.amount) FROM payment_allocation_reversals a WHERE a.reversal_id=r.id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_count BEFORE INSERT ON payment_reversal_receipts
WHEN NOT EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.id AND (SELECT COUNT(*) FROM payment_allocations a WHERE a.payment_id=r.payment_id)=(SELECT COUNT(*) FROM payment_allocation_reversals a WHERE a.reversal_id=r.id))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_credit BEFORE INSERT ON payment_reversal_receipts
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.id AND r.mode='to_credit' AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='payment_reversal' AND l.source_id=r.id AND l.origin_id IS NULL AND l.amount=r.amount AND l.currency=r.currency))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_receipt_cash BEFORE INSERT ON payment_reversal_receipts
WHEN EXISTS(SELECT 1 FROM payment_reversals r JOIN credit_ledger l ON l.source_type='payment_reversal' AND l.source_id=r.id WHERE r.id=NEW.id AND r.mode='cash_correction')
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_payment_reversal_allocation_update BEFORE UPDATE ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.payment_id OR r.payment_id=NEW.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversal_allocation_delete BEFORE DELETE ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_payment_reversal_allocation_insert BEFORE INSERT ON payment_allocations
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id OR r.payment_id=(SELECT a.payment_id FROM payment_allocations a WHERE a.id=NEW.id))
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_facts BEFORE UPDATE ON payments
WHEN (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=OLD.id AND h.status='confirmed')) AND (NEW.id IS NOT OLD.id OR NEW.kind IS NOT OLD.kind OR NEW.amount IS NOT OLD.amount OR NEW.currency IS NOT OLD.currency)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_date BEFORE UPDATE ON payments
WHEN (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=OLD.id AND h.status='confirmed')) AND (NEW.paid_at IS NOT OLD.paid_at OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_keys BEFORE UPDATE ON payments
WHEN (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=OLD.id AND h.status='confirmed')) AND (NEW.idempotency_key_hash IS NOT OLD.idempotency_key_hash OR NEW.request_hash IS NOT OLD.request_hash OR NEW.txn_ref_hash IS NOT OLD.txn_ref_hash)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_delete BEFORE DELETE ON payments
WHEN (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=OLD.id AND h.status='confirmed'))
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_family BEFORE UPDATE ON payments
WHEN (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=OLD.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=OLD.id AND h.status='confirmed')) AND NEW.family_id<>OLD.family_id AND NOT EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id) SELECT 1 FROM ancestors WHERE id=OLD.family_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
CREATE TRIGGER billing_credit_payment_replace BEFORE INSERT ON payments
WHEN EXISTS(SELECT 1 FROM payments p WHERE (p.id=NEW.id OR p.idempotency_key_hash=NEW.idempotency_key_hash OR p.txn_ref_hash=NEW.txn_ref_hash) AND (EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=p.id) OR EXISTS(SELECT 1 FROM payment_allocations a JOIN credit_notes n ON n.invoice_id=a.invoice_id JOIN credit_note_history h ON h.note_id=n.id WHERE a.payment_id=p.id AND h.status='confirmed')))
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;
DROP TRIGGER billing_credit_ledger_source;
CREATE TRIGGER billing_credit_ledger_source BEFORE INSERT ON credit_ledger
WHEN NEW.source_type='credit_note' AND (NEW.origin_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='draft' WHERE n.id=NEW.source_id AND n.currency=NEW.currency AND NEW.amount<=n.amount AND NOT EXISTS(SELECT 1 FROM credit_note_history x WHERE x.note_id=n.id AND x.version=2)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_reversal_origin BEFORE INSERT ON credit_ledger
WHEN NEW.source_type='payment_reversal' AND (NEW.origin_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_reversals r WHERE r.id=NEW.source_id AND r.mode='to_credit' AND r.amount=NEW.amount AND r.currency=NEW.currency AND NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=r.id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_consumption_origin BEFORE INSERT ON credit_ledger
WHEN NEW.source_type IN ('credit_application','refund') AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.origin_id AND l.origin_id IS NULL AND l.currency=NEW.currency AND NEW.amount<0 AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0))>=-NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_consumption_confirmed BEFORE INSERT ON credit_ledger
WHEN NEW.source_type IN ('credit_application','refund') AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.origin_id AND (EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.source_type='credit_note' AND n.id=l.source_id AND h.credit_amount=l.amount) OR EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE l.source_type='payment_reversal' AND r.id=l.source_id AND r.mode='to_credit' AND r.amount=l.amount)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_invoice BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN families f ON f.id=i.family_id WHERE i.id=NEW.invoice_id AND i.currency=NEW.currency AND i.status IN ('open','partial') AND i.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_managed BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=NEW.invoice_id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history t WHERE t.draft_id=h.draft_id AND t.version=3))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_balance BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.amount<=i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_family BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN credit_ledger l ON l.id=NEW.origin_id WHERE i.id=NEW.invoice_id AND l.origin_id IS NULL AND l.currency=NEW.currency AND (EXISTS(SELECT 1 FROM credit_notes n JOIN invoices s ON s.id=n.invoice_id WHERE l.source_type='credit_note' AND n.id=l.source_id AND s.family_id=i.family_id) OR EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts x ON x.id=r.id JOIN payments p ON p.id=r.payment_id WHERE l.source_type='payment_reversal' AND r.id=l.source_id AND p.family_id=i.family_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_consumption BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=NEW.id AND l.origin_id=NEW.origin_id AND l.amount=-NEW.amount AND l.currency=NEW.currency)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_consumption_count BEFORE INSERT ON credit_applications
WHEN (SELECT COUNT(*) FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=NEW.id)<>1
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_journal BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.source_type='credit_application' AND j.source_id=NEW.id AND j.posting_kind='apply' AND j.status='posted' AND j.currency=NEW.currency AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_date BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.posting_date IN (date(NEW.created_at,'+2 hours'),date(NEW.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_count BEFORE INSERT ON credit_applications
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_debit BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='family_credit' AND l.category_version_id IS NULL AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_credit BEFORE INSERT ON credit_applications
WHEN NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='receivable' AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_invoice_void BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_correction_history BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.draft_id AND h.status='confirmed' AND (EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history c ON c.note_id=n.id WHERE n.invoice_id=h.invoice_id AND c.status='confirmed') OR EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=h.invoice_id)))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_no_generic_reverse BEFORE INSERT ON journal_entries
WHEN NEW.reversal_of IS NOT NULL AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.reversal_of AND (j.source_type IN ('credit_note','credit_application','payment_reversal') OR (j.source_type='payment' AND EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)) OR (j.source_type='refund' AND EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id AND r.credit_lot_id IS NOT NULL))))
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
DROP TRIGGER billing_credit_refund_approvals_guard;
CREATE TRIGGER billing_credit_refund_approvals_guard BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NULL AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END JOIN invoice_draft_history h ON h.invoice_id=a.invoice_id WHERE h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_reversed BEFORE INSERT ON refund_approvals
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_single BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND CASE WHEN json_valid(NEW.allocations_json) THEN json_type(NEW.allocations_json)<>'array' OR json_array_length(NEW.allocations_json)<>1 ELSE 1 END
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_lot BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_credit_refunds_guard;
CREATE TRIGGER billing_credit_refunds_guard BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NULL AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END JOIN invoice_draft_history h ON h.invoice_id=a.invoice_id WHERE h.status='confirmed')
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_reversed BEFORE INSERT ON refunds
WHEN EXISTS(SELECT 1 FROM payment_reversals r WHERE r.payment_id=NEW.payment_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_single BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND CASE WHEN json_valid(NEW.allocations_json) THEN json_type(NEW.allocations_json)<>'array' OR json_array_length(NEW.allocations_json)<>1 ELSE 1 END
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_lot BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE l.id=NEW.credit_lot_id AND l.source_type='credit_note' AND l.origin_id IS NULL AND l.currency=NEW.currency AND h.credit_amount=l.amount AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.allocations_json) THEN NEW.allocations_json ELSE '[]' END) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=n.invoice_id AND a.payment_id=NEW.payment_id))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refund_approvals_balance BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.id=NEW.credit_lot_id AND (l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0))>=NEW.amount)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_approval_lot BEFORE INSERT ON refunds
WHEN NOT EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=NEW.approval_id AND a.credit_lot_id IS NEW.credit_lot_id)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_consumption BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=NEW.id AND l.origin_id=NEW.credit_lot_id AND l.amount=-NEW.amount AND l.currency=NEW.currency)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_consumption_count BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND (SELECT COUNT(*) FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=NEW.id)<>1
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_journal BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted') AND j.currency=NEW.currency AND j.reversal_of IS NULL AND j.posting_date IN (date(NEW.created_at,'+2 hours'),date(NEW.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_journal_count BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted'))<>2
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_journal_debit BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted') AND a.code='family_credit' AND l.category_version_id IS NULL AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
CREATE TRIGGER billing_credit_refunds_journal_credit BEFORE INSERT ON refunds
WHEN NEW.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=(SELECT j.id FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=NEW.id AND j.posting_kind='refund' AND j.status='posted') AND a.code='cash' AND l.category_version_id IS NULL AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_refund_conflict'); END;
DROP TRIGGER billing_allocation_invoice_limit;
CREATE TRIGGER billing_allocation_invoice_limit BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.amount<=i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)))
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
DROP TRIGGER billing_allocation_invoice_status;
CREATE TRIGGER billing_allocation_invoice_status BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND NEW.invoice_status_after=CASE WHEN NEW.amount=i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)) THEN 'paid' ELSE 'partial' END)
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
DROP TRIGGER billing_credit_history_split;
CREATE TRIGGER billing_credit_history_split BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND NEW.debt_reduction+NEW.credit_amount=n.amount AND NEW.debt_reduction=MIN(n.amount,i.total-(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_credit_history_refund;
CREATE TRIGGER billing_credit_history_refund BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM credit_notes n JOIN invoices i ON i.id=n.invoice_id WHERE n.id=NEW.note_id AND EXISTS(SELECT 1 FROM refunds r JOIN json_each(r.allocations_json) j JOIN payment_allocations a ON a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END WHERE a.invoice_id=i.id AND r.credit_lot_id IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_draft_correction_guard_2;
CREATE TRIGGER billing_draft_correction_guard_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoices i ON i.id=h.invoice_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
 JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.draft_id=NEW.draft_id AND h.status='confirmed'
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
DROP TRIGGER billing_draft_invoice_void_guard_2;
CREATE TRIGGER billing_draft_invoice_void_guard_2 BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND OLD.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.invoice_id=OLD.id AND t.status IN ('voided','returned')
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=OLD.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
DROP VIEW credit_balance_lots;
CREATE VIEW credit_balance_lots AS
SELECT l.id,l.source_type,l.source_id,i.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)) AS balance
FROM credit_ledger l JOIN credit_notes n ON n.id=l.source_id JOIN invoices i ON i.id=n.invoice_id JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed'
WHERE l.source_type='credit_note' AND l.origin_id IS NULL
UNION ALL SELECT l.id,l.source_type,l.source_id,p.family_id,l.currency,l.amount AS original_amount,(l.amount+COALESCE((SELECT SUM(x.amount) FROM credit_ledger x WHERE x.origin_id=l.id),0)) AS balance
FROM credit_ledger l JOIN payment_reversals r ON r.id=l.source_id JOIN payment_reversal_receipts s ON s.id=r.id JOIN payments p ON p.id=r.payment_id
WHERE l.source_type='payment_reversal' AND l.origin_id IS NULL;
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
 WHEN ((i.status IN ('open','partial','paid') OR (i.status='void' AND EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_state t ON t.draft_id=h.draft_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=h.invoice_id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted' WHERE h.invoice_id=i.id AND h.status='confirmed' AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)))))) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_state t ON t.draft_id=h.draft_id JOIN invoice_drafts d ON d.id=h.draft_id WHERE h.invoice_id=i.id
 AND (d.family_id<>i.family_id OR d.currency<>i.currency OR d.period_start<>i.period_start OR d.period_end<>i.period_end OR d.due_date<>i.due_date OR d.subtotal<>i.subtotal OR d.discount_total<>i.discount_total OR d.total<>i.total
 OR (t.status IN ('voided','returned') AND i.status<>'void')))) IS NOT TRUE THEN 0
 WHEN (i.total=i.subtotal-i.discount_total) IS NOT TRUE THEN 0
 WHEN (i.total>0) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id AND (l.deleted_at IS NOT NULL OR l.currency<>i.currency))) IS NOT TRUE THEN 0
 WHEN ((NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id) AND NOT EXISTS(SELECT 1 FROM invoice_issuances s WHERE s.invoice_id=i.id)
 OR (i.subtotal=(SELECT SUM(l.amount) FROM invoice_lines l WHERE l.invoice_id=i.id) AND i.discount_total=(SELECT SUM(l.discount_amount) FROM invoice_lines l WHERE l.invoice_id=i.id)))) IS NOT TRUE THEN 0
 WHEN ((COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))<=i.total) IS NOT TRUE THEN 0
 WHEN ((i.status='void' OR i.status=CASE WHEN (COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))=0 THEN 'open'
 WHEN (COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))=i.total THEN 'paid' ELSE 'partial' END)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN payments p ON p.id=a.payment_id WHERE a.invoice_id=i.id
 AND (a.deleted_at IS NOT NULL OR p.id IS NULL OR p.deleted_at IS NOT NULL OR p.kind<>'payment' OR p.family_id<>i.family_id OR p.currency<>i.currency OR a.currency<>i.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM invoices i;
DROP VIEW ledger_legacy_payment_facts;
CREATE VIEW ledger_legacy_payment_facts AS
SELECT p.id AS source_id,p.currency,p.paid_at AS instant,p.amount,p.amount AS gross,0 AS discount,
 CASE
 WHEN (length(p.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(p.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (p.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(p.paid_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',p.paid_at) IS p.paid_at) IS NOT TRUE THEN 0
 WHEN (p.kind='payment') IS NOT TRUE THEN 0
 WHEN (p.deleted_at IS NULL) IS NOT TRUE THEN 0
 WHEN (p.amount=(SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN invoices i ON i.id=a.invoice_id WHERE a.payment_id=p.id
 AND (a.deleted_at IS NOT NULL OR i.id IS NULL OR i.deleted_at IS NOT NULL OR (i.status NOT IN ('open','partial','paid') AND NOT (i.status='void' AND EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))) OR i.family_id<>p.family_id OR i.currency<>p.currency OR a.currency<>p.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM payments p;
DROP VIEW ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_refund_facts AS
SELECT r.id AS source_id,r.currency,r.created_at AS instant,r.amount,r.amount AS gross,0 AS discount,
 CASE
 WHEN (length(r.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(r.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (r.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(r.created_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at) IS r.created_at) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM ledger_legacy_payment_facts p WHERE p.source_id=r.payment_id AND p.valid=1 AND p.currency=r.currency
 AND p.amount>=(SELECT SUM(rr.amount) FROM refunds rr WHERE rr.payment_id=r.payment_id))) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=r.approval_id AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.amount=r.amount
 AND a.allocations_json=r.allocations_json AND a.idempotency_key_hash=r.idempotency_key_hash AND a.reason_code=r.reason_code AND a.requester_actor=r.created_by AND a.created_by<>r.created_by AND a.credit_lot_id IS r.credit_lot_id)) IS NOT TRUE THEN 0
 WHEN (json_type(r.allocations_json)='array') IS NOT TRUE THEN 0
 WHEN (json_array_length(r.allocations_json) BETWEEN 1 AND 50) IS NOT TRUE THEN 0
 WHEN (r.amount=(SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(r.allocations_json) j)) IS NOT TRUE THEN 0
 WHEN ((SELECT COUNT(DISTINCT CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END) FROM json_each(r.allocations_json) j)=json_array_length(r.allocations_json)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM json_each(r.allocations_json) j WHERE json_type(j.value,'$.amount') IS NOT 'integer' OR json_extract(j.value,'$.amount')<=0
 OR NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.deleted_at IS NULL
 AND a.amount>=(SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds rr,json_each(rr.allocations_json) x WHERE rr.payment_id=r.payment_id AND json_extract(x.value,'$.allocation_id')=a.id)))) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM payment_reversals x WHERE x.payment_id=r.payment_id)) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=r.id AND l.origin_id=r.credit_lot_id AND l.amount=-r.amount AND l.currency=r.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM refunds r;
DROP VIEW ledger_legacy_refund_expected_lines;
CREATE VIEW ledger_legacy_refund_expected_lines AS
SELECT 'refund' AS source_type,r.id AS source_id,'refund' AS posting_kind,r.currency,
 CASE slot.value WHEN 1 THEN CASE WHEN r.credit_lot_id IS NULL THEN 'returns' ELSE 'family_credit' END WHEN 2 THEN 'cash' END AS role_code,
 CASE WHEN slot.value=1 AND r.credit_lot_id IS NULL THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN r.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN r.amount ELSE 0 END AS credit
FROM refunds r CROSS JOIN json_each('[1,2]') slot;
DROP VIEW ledger_legacy_journal_issues;
CREATE VIEW ledger_legacy_journal_issues AS
SELECT j.source_type,j.source_id,issue.value AS issue
FROM ledger_legacy_journal_counts j CROSS JOIN json_each('["duplicate","orphan","unposted_draft","unsupported_source"]') issue
WHERE CASE issue.value
 WHEN 'duplicate' THEN j.source_type IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application') AND j.posted_count>1
 WHEN 'orphan' THEN j.posted_count>0 AND CASE j.source_type
  WHEN 'invoice' THEN NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=j.source_id)
  WHEN 'payment' THEN NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=j.source_id)
  WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=j.source_id)
  WHEN 'credit_note' THEN NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=j.source_id AND h.status='confirmed')
  WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=j.source_id)
  WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=j.source_id)
  ELSE 0 END
 WHEN 'unposted_draft' THEN j.draft_count>0
 WHEN 'unsupported_source' THEN j.posted_count>0 AND j.source_type NOT IN ('invoice','payment','refund','credit_note','payment_reversal','credit_application') AND NOT (j.source_type='journal_reversal' AND j.posted_count=1 AND EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id))))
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
 ELSE 0 END
UNION ALL SELECT 'payment_reversal',r.id,issue.value FROM payment_reversals r CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=r.id)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=r.journal_id AND j.status='posted')
 WHEN 'amount_mismatch' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=r.journal_id AND j.source_type='payment_reversal' AND j.source_id=r.id AND j.currency=r.currency AND j.posting_kind=r.mode)
 ELSE 0 END
UNION ALL SELECT 'credit_application',a.id,issue.value FROM credit_applications a CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN NOT EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='credit_application' AND l.source_id=a.id AND l.origin_id=a.origin_id AND l.amount=-a.amount AND l.currency=a.currency)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=a.journal_id AND j.status='posted')
 WHEN 'amount_mismatch' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=a.journal_id AND j.source_type='credit_application' AND j.source_id=a.id AND j.currency=a.currency AND j.posting_kind='apply')
 ELSE 0 END
UNION ALL SELECT 'credit_ledger',l.id,'invalid_source' FROM credit_ledger l
WHERE CASE l.source_type
 WHEN 'payment_reversal' THEN NOT EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=l.source_id)
 WHEN 'credit_application' THEN NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.id=l.source_id AND a.origin_id=l.origin_id AND a.amount=-l.amount AND a.currency=l.currency)
 WHEN 'refund' THEN NOT EXISTS(SELECT 1 FROM refunds r WHERE r.id=l.source_id AND r.credit_lot_id=l.origin_id AND r.amount=-l.amount AND r.currency=l.currency)
 ELSE 0 END;

DROP VIEW ledger_legacy_payment_expected_lines;
CREATE VIEW ledger_legacy_payment_expected_lines AS
SELECT 'payment' AS source_type,d.id AS source_id,'record' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'cash' WHEN 2 THEN 'receivable' END AS role_code,
 0 AS is_category,
 CASE WHEN slot.value=1 THEN d.amount ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.amount ELSE 0 END AS credit
FROM payments d CROSS JOIN json_each('[1,2]') slot;
CREATE TRIGGER billing_credit_history_original_live BEFORE INSERT ON credit_note_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM credit_notes n JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=n.invoice_id JOIN journal_entries r ON r.reversal_of=j.id WHERE n.id=NEW.note_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
CREATE TRIGGER billing_credit_application_original_live BEFORE INSERT ON credit_applications
WHEN EXISTS(SELECT 1 FROM journal_entries j JOIN journal_entries r ON r.reversal_of=j.id WHERE j.source_type='invoice' AND j.source_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
