-- 0192 (٧ ديسمبر ٢٠٢٦): سبب المطابقة بقى دقيق — كل شرط من الستة بيكود لوحده.
-- العيب اللي على الستيدج: خمس قيود ديسمبر سليمة بالكامل ما عدا **تاريخ الترحيل**، وكانت بتطلع
-- «القيد مش مطابق للمستند» (amount_mismatch) — فأحمد يدوّر في المبالغ وهي صح. السبب الحقيقي تاريخ.
-- الشروط نفسها بالحرف من 0106 (دفعة/مرتجع) و0181 (فاتورة): مفيش شرط جديد، مفيش شرط اتشال،
-- ومفيش شرط اتخفّف. اللي اتغيّر إن كل شرط بقى يطلع كوده بدل ما الستة يتلمّوا في كود واحد.
DROP VIEW ledger_legacy_invoice_issues;
CREATE VIEW ledger_legacy_invoice_issues AS
SELECT 'invoice' AS source_type,d.id AS source_id,issue.value AS issue
FROM invoices d CROSS JOIN json_each('["invalid_source","missing","posting_kind_mismatch","journal_currency_mismatch","reversal_entry_mismatch","posting_date_mismatch","line_count_mismatch","line_amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN EXISTS(SELECT 1 FROM ledger_legacy_invoice_facts f WHERE f.source_id=d.id AND f.valid<>1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=d.id AND j.posting_kind='issue' AND j.status='posted')
 WHEN 'posting_kind_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted' AND j.posting_kind<>'issue')
 WHEN 'journal_currency_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted' AND j.currency<>d.currency)
 WHEN 'reversal_entry_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted' AND j.reversal_of IS NOT NULL)
 WHEN 'posting_date_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
  AND j.posting_date IS NOT COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc))
  AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals x
    JOIN period_lock_actions a ON a.id=x.period_lock_action_id
    JOIN invoice_issuances s ON s.invoice_id=d.id
    WHERE x.invoice_id=d.id AND x.journal_id=j.id
     AND x.original_date IS COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc))
     AND x.posting_date IS j.posting_date
     AND a.action='close' AND a.period=substr(x.original_date,1,7) AND s.created_by IS x.created_by
     AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted')))
 WHEN 'line_count_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
  AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id))
 WHEN 'line_amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
  AND EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id AND NOT EXISTS(
   SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)))
 ELSE 0 END;
DROP VIEW ledger_legacy_payment_issues;
CREATE VIEW ledger_legacy_payment_issues AS
SELECT 'payment' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_payment_facts d CROSS JOIN json_each('["invalid_source","missing","posting_kind_mismatch","journal_currency_mismatch","reversal_entry_mismatch","posting_date_mismatch","line_count_mismatch","line_amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR EXISTS(SELECT 1 FROM ledger_payment_allocation_audit_issues a WHERE a.source_id=d.source_id) OR NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.posting_kind='record' AND j.status='posted')
 WHEN 'posting_kind_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted' AND j.posting_kind<>'record')
 WHEN 'journal_currency_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted' AND j.currency<>d.currency)
 WHEN 'reversal_entry_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted' AND j.reversal_of IS NOT NULL)
 WHEN 'posting_date_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
  AND NOT EXISTS(SELECT 1 FROM ledger_payment_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id)))
 WHEN 'line_count_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
  AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id))
 WHEN 'line_amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='payment' AND j.source_id=d.source_id AND j.status='posted'
  AND EXISTS(SELECT 1 FROM ledger_legacy_payment_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
   SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL AND (e.account_id IS NULL OR l.account_id=e.account_id))))
 ELSE 0 END;
DROP VIEW ledger_legacy_refund_issues;
CREATE VIEW ledger_legacy_refund_issues AS
SELECT 'refund' AS source_type,d.source_id,issue.value AS issue
FROM ledger_legacy_refund_facts d CROSS JOIN json_each('["invalid_source","missing","posting_kind_mismatch","journal_currency_mismatch","reversal_entry_mismatch","posting_date_mismatch","line_count_mismatch","line_amount_mismatch"]') issue
WHERE CASE issue.value
 WHEN 'invalid_source' THEN d.valid<>1 OR NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1)
 WHEN 'missing' THEN NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.posting_kind='refund' AND j.status='posted')
 WHEN 'posting_kind_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted' AND j.posting_kind<>'refund')
 WHEN 'journal_currency_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted' AND j.currency<>d.currency)
 WHEN 'reversal_entry_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted' AND j.reversal_of IS NOT NULL)
 WHEN 'posting_date_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
  AND NOT EXISTS(SELECT 1 FROM ledger_refund_posting_dates x WHERE x.source_id=d.source_id AND x.valid=1 AND x.posting_date=j.posting_date AND (x.deferral_id IS NULL OR x.deferred_journal_id=j.id)))
 WHEN 'line_count_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
  AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id))
 WHEN 'line_amount_mismatch' THEN EXISTS(SELECT 1 FROM journal_entries j
  WHERE j.source_type='refund' AND j.source_id=d.source_id AND j.status='posted'
  AND EXISTS(SELECT 1 FROM ledger_legacy_refund_expected_lines e WHERE e.source_id=d.source_id AND NOT EXISTS(
   SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL AND (e.account_id IS NULL OR l.account_id=e.account_id))))
 ELSE 0 END;
-- جدول القبول (0184) **مش بيتمسّ** وسبب: قيد CHECK بتاعه عشرة أكواد، وإعادة بناء الجدول بتستلزم
-- شيل trigger الحارس `ledger_period_actions_reconciled` وإعادة كتابته — وده trigger مش من حقي ألمسه.
-- الحل: صف 0184 بيفضل **مرساة** بكود العيلة زي ما هو، والكود الدقيق بيتسجل في جدول جديد
-- (`ledger_reconciliation_acceptance_codes`) في ميجريشن 0193، والقبول بقى لكل كود لوحده — مفيش تغطية للعيلة.
-- الجدول المشتق (0187) بيتفضّى عشان يتعبّى بالأكواد الجديدة من الـviews وقت أول قراءة/إقفال.
DELETE FROM reconciliation_issues;
