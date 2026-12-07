-- 0190: حارس الإقفال يمنع كمان البند غير المقبول اللي فترة مستنده = الشهر المطلوب حتى لو قيده اترحّل في شهر تاني.
-- قرار المنسق ٧ ديسمبر ٢٠٢٦: نفس الـ13 حارس، نفس الـviews، مفيش توسيع — بيضاف شرط واحد بيقرا جدول reconciliation_issues
-- (اللي بيحمل الفترتين: فترة المستند وفترة الترحيل). العيب ظهر في الـ٨ بنود اللي على الستيدج: مستنداتهم سبتمبر/أكتوبر وقيدهم 2026-12-01،
-- فإقفال سبتمبر كان بيعدي وفيه بند مستنده سبتمبر.
-- 0185: حارسات الإقفال (١٣ حارس، واحد لكل view) تبقى على فترة الشهر المطلوب وتستثني البند المقبول.
-- قرار المنسق ٧ ديسمبر ٢٠٢٦: بند في شهر تاني أو في فترة مقفولة مينفعش يمنع إقفال الشهر المطلوب،
-- والبند المقبول بتسوية موثّقة (ميجريشن 0184) مبقاش فيتو. النطاق زي ما هو: نفس الـ13 view، مفيش توسيع،
-- ومفيش أي view اتغيّر. تنسيب البند: تاريخ ترحيل قيده (أي حالة)، وإلا تاريخ مستنده المحاسبي،
-- واللي تاريخه مش معروف يفضل يمنع (fail-closed).
DROP TRIGGER ledger_period_actions_reconciled;
CREATE TRIGGER ledger_period_actions_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_legacy_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period))
  OR EXISTS(SELECT 1 FROM journal_entries WHERE status='draft' AND substr(posting_date,1,7)=NEW.period))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_credit_note_reconciled;
CREATE TRIGGER ledger_period_credit_note_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_credit_note_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_payment_reversal_reconciled;
CREATE TRIGGER ledger_period_payment_reversal_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_payment_reversal_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_payment_reversal_original;
CREATE TRIGGER ledger_period_payment_reversal_original BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_payment_reversal_original_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_credit_application_reconciled;
CREATE TRIGGER ledger_period_credit_application_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_credit_application_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_credit_ledger_reconciled;
CREATE TRIGGER ledger_period_credit_ledger_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_credit_ledger_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_ad_spend_observation_reconciled;
CREATE TRIGGER ledger_period_ad_spend_observation_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_ad_spend_observation_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_ad_spend_reconciled;
CREATE TRIGGER ledger_period_ad_spend_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_ad_spend_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_expense_reconciled;
CREATE TRIGGER ledger_period_expense_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_expense_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_expense_payment_reconciled;
CREATE TRIGGER ledger_period_expense_payment_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_expense_payment_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_payroll_accrual_reconciled;
CREATE TRIGGER ledger_period_payroll_accrual_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_payroll_accrual_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_payroll_payment_reconciled;
CREATE TRIGGER ledger_period_payroll_payment_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM ledger_payroll_payment_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
DROP TRIGGER ledger_period_refund_cancellation_reconciled;
CREATE TRIGGER ledger_period_refund_cancellation_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM reconciliation_issues r
    WHERE r.accepted=0 AND (r.period_key=NEW.period OR r.posting_period_key=NEW.period))
  OR   EXISTS(SELECT 1 FROM refund_cancellation_issues i
    WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
      WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
    AND (COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END) IS NULL OR substr(COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),CASE i.source_type
  WHEN 'invoice' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='invoice' AND x.source_id=i.source_id)
  WHEN 'payment' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='payment' AND x.source_id=i.source_id)
  WHEN 'refund' THEN (SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='refund' AND x.source_id=i.source_id)
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id)
  WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id)
  ELSE NULL END),1,7)=NEW.period)))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;
