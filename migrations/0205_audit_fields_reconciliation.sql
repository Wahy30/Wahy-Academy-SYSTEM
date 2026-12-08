-- 0205 (٨ ديسمبر ٢٠٢٦): حقول التدقيق الناقصة على جدولين — الحارس schema-audit-fields كان أحمر على 5f324705.
-- القاعدة (أحمد، ١ ديسمبر ٢٠٢٦): كل صف بيحمل مين وامتى عمله ومين وامتى عدّله آخر مرة.
-- reconciliation_issues (0187) اتولد من غير الأربعة؛ subscription_scheduled_changes (0198) من غير updated_*.
-- الاتنين مش append-only (بيتعدّلوا)، فمحتاجين الأربعة — مش الاتنين بس.
-- القيمة الافتراضية '' للصفوف القديمة بس: الجدول المشتق بيتعاد بناؤه كامل (DELETE + INSERT من الـ13 view)،
-- والصفوف الجديدة بتتكتب بالوقت والفاعل من reconciliation-issues-store.ts. نفس أسلوب 0152 (created_by DEFAULT '').
ALTER TABLE reconciliation_issues ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE reconciliation_issues ADD COLUMN created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE reconciliation_issues ADD COLUMN updated_at TEXT;
ALTER TABLE reconciliation_issues ADD COLUMN updated_by TEXT;
ALTER TABLE subscription_scheduled_changes ADD COLUMN updated_at TEXT;
ALTER TABLE subscription_scheduled_changes ADD COLUMN updated_by TEXT;
