-- 0193 (٧ ديسمبر ٢٠٢٦): القبول بقى **لكل كود دقيق** مش للعيلة.
-- قرار الأب: قبول بند تاريخ مينفعش يغطي فرق مبلغ حقيقي على نفس المستند — ده تسريب.
-- القيد اللي منع الحل المباشر: `ledger_reconciliation_acceptances` فيها UNIQUE(source_type,source_id,issue)
-- وCHECK على عشرة أكواد، وtrigger منع تعديل/حذف — فتعدّد القبول على نفس المستند مستحيل جواها،
-- وإعادة بنائها بتستلزم شيل trigger الحارس `ledger_period_actions_reconciled`، وده trigger مش من حقنا نلمسه.
-- الحل: جدول جديد للأكواد المقبولة، والصف القديم يفضل **مرساة** (زي ما هو بالحرف، مفيش صف بيتغيّر أو يتشال).
CREATE TABLE ledger_reconciliation_acceptance_codes (
  acceptance_id TEXT NOT NULL,
  code TEXT NOT NULL CHECK(code IN ('invalid_source','missing','duplicate','orphan','amount_mismatch','unposted_draft','unsupported_source','cancellation_without_receipt','receipt_without_restore','restore_without_receipt','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch')),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  PRIMARY KEY(acceptance_id,code)
);
CREATE INDEX idx_reconciliation_acceptance_codes_code ON ledger_reconciliation_acceptance_codes(code);
CREATE TRIGGER ledger_reconciliation_acceptance_codes_no_update BEFORE UPDATE ON ledger_reconciliation_acceptance_codes
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_reconciliation_acceptance_codes_no_delete BEFORE DELETE ON ledger_reconciliation_acceptance_codes
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
-- الأكواد غير العائلية: القبول القديم نفسه هو الكود الدقيق.
INSERT OR IGNORE INTO ledger_reconciliation_acceptance_codes (acceptance_id,code,created_at,created_by)
SELECT a.id,a.issue,a.created_at,a.created_by FROM ledger_reconciliation_acceptances a
WHERE a.issue NOT IN ('amount_mismatch','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch');
-- قبول `amount_mismatch` القديم (قبل التقسيم) بيتحوّل لأكواد **اللي موجودة فعلًا على المستند وقت الميجريشن**،
-- مش للعيلة كلها: بند تاريخ مقبول النهاردة مش بيغطي فرق مبلغ يظهر بكرة.
INSERT OR IGNORE INTO ledger_reconciliation_acceptance_codes (acceptance_id,code,created_at,created_by)
SELECT a.id,x.issue,a.created_at,a.created_by
FROM ledger_reconciliation_acceptances a
JOIN ledger_reconciliation_all_issues x ON x.source_type=a.source_type AND x.source_id=a.source_id
WHERE a.issue='amount_mismatch' AND x.issue IN ('posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch');
-- الجدول المشتق بيتفضّى عشان يتعبّى بالقبول الجديد.
DELETE FROM reconciliation_issues;
