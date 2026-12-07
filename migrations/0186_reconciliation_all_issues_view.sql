-- 0186: view واحدة لكل بنود المطابقة (١٣ مصدر) — قرار المنسق ٧ ديسمبر ٢٠٢٦.
-- السبب: شاشة إقفال الشهر كانت بتنفّذ ٣٩ statement في الطلب الواحد (١٣ عدّاد عام + ١٣ عدّاد فترة + ١٣ صفحة)
-- على نفس قاعدة D1 الأحادية الخيط، والنتيجة 500 متقطع على GET /billing/ledger/periods/{period}/checklist.
-- الـview ده **جديد** بيجمع الـ١٣ الموجودين زي ما هما. مفيش أي تعديل على أي view أو trigger أو عمود موجود،
-- ومفيش أي منطق جديد: نفس الثلاثة أعمدة (source_type, source_id, issue) بالحرف.
-- D1 بيرفض أي compound فيه أكتر من ٥ SELECT terms، فالتجميع على ٣ مجموعات (٥+٥+٣) والتركيب ٣ terms.
CREATE VIEW ledger_reconciliation_all_issues AS
SELECT source_type,source_id,issue FROM (
  SELECT source_type,source_id,issue FROM ledger_legacy_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_credit_note_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_payment_reversal_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_payment_reversal_original_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_credit_application_issues
)
UNION ALL SELECT source_type,source_id,issue FROM (
  SELECT source_type,source_id,issue FROM ledger_credit_ledger_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_ad_spend_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_ad_spend_observation_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_expense_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_expense_payment_issues
)
UNION ALL SELECT source_type,source_id,issue FROM (
  SELECT source_type,source_id,issue FROM ledger_payroll_accrual_issues
  UNION ALL SELECT source_type,source_id,issue FROM ledger_payroll_payment_issues
  UNION ALL SELECT source_type,source_id,issue FROM refund_cancellation_issues
);
