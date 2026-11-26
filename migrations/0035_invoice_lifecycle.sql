-- Phase C pilot: confirm and reverse in the caller's Tx. Unconfirmed, owner to confirm.
-- Old issuance/payment behavior remains unchanged for invoices outside the draft workflow.
CREATE TRIGGER billing_draft_confirm_guard BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND i.family_id=d.family_id
 AND i.currency=d.currency
 AND i.period_start=d.period_start
 AND i.period_end=d.period_end
 AND i.due_date=d.due_date)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND i.subtotal=d.subtotal
 AND i.discount_total=d.discount_total
 AND i.total=d.total
 AND i.status='open')
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_3 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND i.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_4 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND EXISTS(SELECT 1 FROM invoice_issuances s WHERE s.invoice_id=i.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_5 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND EXISTS(SELECT 1 FROM (SELECT COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END
 FROM settings WHERE key='finance.invoice_discount_cap_bps' AND deleted_at IS NULL),2000) AS cap_bps) c WHERE c.cap_bps BETWEEN 0 AND 10000 AND d.discount_total<=(d.subtotal/10000)*c.cap_bps+((d.subtotal%10000)*c.cap_bps)/10000))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_6 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND (SELECT COUNT(*) FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id)=1)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_7 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND (SELECT COUNT(*) FROM invoice_lines l WHERE l.invoice_id=i.id)=(SELECT COUNT(*) FROM invoice_draft_lines l WHERE l.draft_id=d.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_8 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND NOT EXISTS(SELECT 1 FROM invoice_draft_lines l WHERE l.draft_id=d.id AND NOT EXISTS(SELECT 1 FROM invoice_lines x WHERE x.invoice_id=i.id AND x.subscription_id=l.subscription_id AND x.currency=l.currency AND x.amount=l.amount AND x.discount_amount=l.line_discount+l.invoice_discount AND x.deleted_at IS NULL)))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_source_id BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND (length(NEW.invoice_id)<>26 OR substr(NEW.invoice_id,1,1) NOT GLOB '[0-7]' OR NEW.invoice_id GLOB '*[^0-9A-HJKMNP-TV-Z]*')
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_source_date BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND length(i.created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',i.created_at) IS i.created_at)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_unpaid BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_source_subtotal BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND i.subtotal=(SELECT SUM(l.amount) FROM invoice_lines l WHERE l.invoice_id=i.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_source_discount BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND i.discount_total=(SELECT SUM(l.discount_amount) FROM invoice_lines l WHERE l.invoice_id=i.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_source_lines BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id WHERE i.id=NEW.invoice_id AND (l.deleted_at IS NOT NULL OR l.currency<>i.currency))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_journal_shape BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.currency=i.currency AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_journal_date BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.posting_date IN (date(i.created_at,'+2 hours'),date(i.created_at,'+3 hours')))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_journal_count BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)=CASE WHEN i.discount_total>0 THEN 3 ELSE 2 END)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_receivable BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id JOIN journal_lines l ON l.entry_id=j.id JOIN ledger_accounts a ON a.id=l.account_id WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND a.code='receivable' AND l.category_version_id IS NULL AND (l.currency,l.debit,l.credit)=(i.currency,i.total,0) AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_tuition BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id JOIN journal_lines l ON l.entry_id=j.id JOIN ledger_accounts a ON a.id=l.account_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=a.id JOIN financial_categories c ON c.id=h.category_id AND c.category_type=a.account_type WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND c.code='tuition' AND (l.currency,l.debit,l.credit)=(i.currency,0,i.subtotal) AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_discount BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM invoices i WHERE i.id=NEW.invoice_id AND i.discount_total>0) AND NOT EXISTS(SELECT 1 FROM journal_entries j JOIN invoices i ON i.id=j.source_id JOIN journal_lines l ON l.entry_id=j.id JOIN ledger_accounts a ON a.id=l.account_id JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=a.id JOIN financial_categories c ON c.id=h.category_id AND c.category_type=a.account_type WHERE i.id=NEW.invoice_id AND j.source_type='invoice' AND j.posting_kind='issue' AND c.code='discount' AND (l.currency,l.debit,l.credit)=(i.currency,i.discount_total,0) AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_confirm_guard_10 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='confirmed' AND NOT EXISTS(
 SELECT 1 FROM invoice_drafts d JOIN invoices i ON i.id=NEW.invoice_id
 WHERE d.id=NEW.draft_id
 AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_correction_guard BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoices i ON i.id=h.invoice_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
 JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.draft_id=NEW.draft_id AND h.status='confirmed'
 AND i.status='open' AND i.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_correction_guard_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoices i ON i.id=h.invoice_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
 JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.draft_id=NEW.draft_id AND h.status='confirmed'
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_correction_guard_3 BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoices i ON i.id=h.invoice_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
 JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.draft_id=NEW.draft_id AND h.status='confirmed'
 AND NOT (COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(j.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(j.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_correction_guard_3_reversal BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('voided','returned') AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoices i ON i.id=h.invoice_id JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
 JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.draft_id=NEW.draft_id AND h.status='confirmed'
 AND NOT (COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(r.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(r.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_invoice_void_guard BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND OLD.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.invoice_id=OLD.id AND t.status IN ('voided','returned')
 AND OLD.status='open' AND OLD.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_invoice_void_guard_2 BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND OLD.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.invoice_id=OLD.id AND t.status IN ('voided','returned')
 AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_invoice_void_guard_3 BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND OLD.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.invoice_id=OLD.id AND t.status IN ('voided','returned')
 AND NOT (COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(j.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(j.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_invoice_void_guard_3_reversal BEFORE UPDATE ON invoices
WHEN NEW.status='void' AND OLD.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
 AND NOT EXISTS(
 SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 JOIN journal_entries j ON j.source_type='invoice' AND j.source_id=OLD.id AND j.posting_kind='issue' AND j.status='posted' JOIN journal_entries r ON r.reversal_of=j.id AND r.status='posted'
 WHERE h.invoice_id=OLD.id AND t.status IN ('voided','returned')
 AND NOT (COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(r.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(r.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_invoice_no_reopen BEFORE UPDATE ON invoices
WHEN OLD.status='void' AND NEW.status<>'void' AND EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_allocation_guard BEFORE INSERT ON payment_allocations
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h JOIN invoice_draft_history t ON t.draft_id=h.draft_id AND t.version=3 WHERE h.invoice_id=NEW.invoice_id AND t.status IN ('voided','returned'))
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;
-- Guard only newly managed invoices; legacy corruption tests and pre-C writers remain unchanged.
CREATE TRIGGER billing_draft_invoice_facts_guard BEFORE UPDATE ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id) AND (NEW.id IS NOT OLD.id OR NEW.currency IS NOT OLD.currency OR NEW.period_start IS NOT OLD.period_start OR NEW.period_end IS NOT OLD.period_end)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_invoice_facts_guard_2 BEFORE UPDATE ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id) AND (NEW.due_date IS NOT OLD.due_date OR NEW.subtotal IS NOT OLD.subtotal OR NEW.discount_total IS NOT OLD.discount_total OR NEW.total IS NOT OLD.total)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_invoice_facts_guard_3 BEFORE UPDATE ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id) AND (NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR NEW.deleted_at IS NOT OLD.deleted_at OR (NEW.family_id<>OLD.family_id AND (NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL) OR NOT EXISTS(
 WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id)
 SELECT 1 FROM ancestors WHERE id=OLD.family_id))))
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_invoice_no_replace BEFORE INSERT ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_invoice_no_delete BEFORE DELETE ON invoices
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_confirmed_lines_no_insert BEFORE INSERT ON invoice_lines
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=NEW.invoice_id OR h.invoice_id=(SELECT l.invoice_id FROM invoice_lines l WHERE l.id=NEW.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_confirmed_lines_no_update BEFORE UPDATE ON invoice_lines
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.invoice_id OR h.invoice_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_confirmed_lines_no_delete BEFORE DELETE ON invoice_lines
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=OLD.invoice_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
-- Reconcile approved voids as original issuance plus exact inverse, not a second revenue reduction.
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
 WHEN (COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)<=i.total) IS NOT TRUE THEN 0
 WHEN ((i.status='void' OR i.status=CASE WHEN COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)=0 THEN 'open'
 WHEN (SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL)=i.total THEN 'paid' ELSE 'partial' END)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM payment_allocations a LEFT JOIN payments p ON p.id=a.payment_id WHERE a.invoice_id=i.id
 AND (a.deleted_at IS NOT NULL OR p.id IS NULL OR p.deleted_at IS NOT NULL OR p.kind<>'payment' OR p.family_id<>i.family_id OR p.currency<>i.currency OR a.currency<>i.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM invoices i;
DROP VIEW ledger_legacy_journal_issues;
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
 WHEN 'unsupported_source' THEN j.posted_count>0 AND j.source_type NOT IN ('invoice','payment','refund') AND NOT (j.source_type='journal_reversal' AND j.posted_count=1 AND EXISTS(SELECT 1 FROM journal_entries r JOIN journal_entries original ON original.id=r.reversal_of JOIN invoices i ON i.id=original.source_id JOIN invoice_draft_history h ON h.invoice_id=i.id AND h.status='confirmed' JOIN invoice_draft_state t ON t.draft_id=h.draft_id WHERE r.source_type=j.source_type AND r.source_id=j.source_id AND r.status='posted' AND original.source_type='invoice' AND original.posting_kind='issue' AND original.status='posted' AND i.status='void' AND i.deleted_at IS NULL AND t.status IN ('voided','returned') AND NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.invoice_id=i.id)))
 ELSE 0 END;

-- Expected journal amounts are independent of source validity; avoid repeated view expansion.
DROP VIEW ledger_legacy_invoice_expected_lines;
CREATE VIEW ledger_legacy_invoice_expected_lines AS
SELECT 'invoice' AS source_type,d.id AS source_id,'issue' AS posting_kind,d.currency,
 CASE slot.value WHEN 1 THEN 'receivable' WHEN 2 THEN 'tuition' ELSE 'discount' END AS role_code,
 CASE WHEN slot.value IN (2,3) THEN 1 ELSE 0 END AS is_category,
 CASE WHEN slot.value=1 THEN d.total WHEN slot.value=3 THEN d.discount_total ELSE 0 END AS debit,
 CASE WHEN slot.value=2 THEN d.subtotal ELSE 0 END AS credit
FROM invoices d CROSS JOIN json_each('[1,2,3]') slot
WHERE slot.value<=2 OR d.discount_total>0;
DROP VIEW ledger_legacy_invoice_issues;
CREATE VIEW ledger_legacy_invoice_posting_mismatches AS
SELECT j.id AS journal_id,d.id AS source_id FROM journal_entries j JOIN invoices d ON d.id=j.source_id
 WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
 AND (j.posting_kind<>'issue' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR j.posting_date NOT IN (date(d.created_at,'+2 hours'),date(d.created_at,'+3 hours'))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)));
CREATE VIEW ledger_legacy_invoice_issues AS
SELECT 'invoice' AS source_type,d.id AS source_id,issue.value AS issue
FROM invoices d CROSS JOIN json_each('["invalid_source","missing","amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN EXISTS(SELECT 1 FROM ledger_legacy_invoice_facts f WHERE f.source_id=d.id AND f.valid<>1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=d.id AND j.posting_kind='issue' AND j.status='posted')
 WHEN 'amount_mismatch' THEN EXISTS(SELECT 1 FROM ledger_legacy_invoice_posting_mismatches m WHERE m.source_id=d.id)
 ELSE 0 END;
