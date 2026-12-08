-- 0189: البند المزدوج (قرار ٧ ديسمبر ٢٠٢٦): `reconciliation_issues` تعرف **فترتين** لكل بند —
-- فترة مستنده (`period_key`، موجودة) وفترة ترحيل قيده (`posting_period_key`، جديدة).
-- السبب: الحارس (0185) بيحسب فترة الترحيل أولًا، والجدول كان بيحسب فترة المستند أولًا،
-- فبند مستنده في سبتمبر وقيده مرحّل في ديسمبر كان الجدول يقول «الشهر جاهز» والحارس يرفض إقفاله.
-- الحساب: MIN(journal_entries.posting_date) للقيد، ولو مفيش قيد بيسقط على تاريخ المستند (fail-closed زي الحارس).
-- العمود ليه قارئ بعد كده (العدّاد + الحارس + الشاشة)؛ دلوقتي إضافي ومش بيغيّر أي سلوك.
ALTER TABLE reconciliation_issues ADD COLUMN posting_period_key TEXT;

UPDATE reconciliation_issues
SET posting_period_key = COALESCE(
  substr((SELECT MIN(j.posting_date) FROM journal_entries j
          WHERE j.source_type = reconciliation_issues.source_type
            AND j.source_id = reconciliation_issues.source_id), 1, 7),
  period_key
);

CREATE INDEX idx_reconciliation_issues_posting_period
  ON reconciliation_issues(posting_period_key, accepted);
