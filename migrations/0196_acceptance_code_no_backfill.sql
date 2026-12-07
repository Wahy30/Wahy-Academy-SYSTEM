-- 0196 (٧ ديسمبر ٢٠٢٦): الـbackfill بتاع 0193 حوّل قبول «فرق مبلغ» عام إلى «اختلاف تاريخ ترحيل» دقيق.
-- العيب على الستيدج: `ledger_reconciliation_acceptances` فيها ٧ صفوف مسجّلة ٠٥:٥٢–٠٦:٠١Z بـ`issue='amount_mismatch'`،
-- و`ledger_reconciliation_acceptance_codes` (اللي أنشأها 0193 في ١٠:٢٨Z) طلعت منها ٥ صفوف كودها `posting_date_mismatch`
-- و`created_at` بتاعها = وقت صف القبول الأصلي. يعني قبول «المبلغ مختلف» اتحوّل لقبول «التاريخ مختلف» —
-- وده إخفاء بند مش قبوله: البنود الخمسة رجعت `accepted=1` من غير ما حد يراجعها كبنود تاريخ.
-- القاعدة (قرار الأب ٧ ديسمبر ٢٠٢٦): **القبول مفتاحه الكود بالحرف.** كود قديم اتقسّم = مفيش قبول جديد بيتولّد منه،
-- والبند يرجع للمراجعة. والاحتياط في اتجاه واحد: نعرض البند مش نخفيه.
-- **نطاق الحذف بالحرف، زي ما الـWHERE بيقول (مش أوسع ولا أضيق):**
-- كل صف في `ledger_reconciliation_acceptance_codes` كوده من الستة الجديدة و`created_at < 2026-12-07T10:28:00Z`
-- (وقت ما 0193 اشتغل على الستيدج). الشرط التالت (`a.issue='amount_mismatch'` على صف القبول) **مش بيفرّق**:
-- كل الأكواد الستة مربوطة بـ`amount_mismatch` في صف القبول بالتصميم (`src/shared/reconciliation-codes.ts`)،
-- فالقبول الحقيقي بكود دقيق ليه برضه صف قبول `amount_mismatch`. الفارق الوحيد الفعلي هو الوقت.
-- **ترتيب النشر بيغيّر الحصيلة، ولازم يبقى متوقع:**
--  • الستيدج (0193 اشتغل ١٠:٢٨Z، والقبولات السبعة ٠٥:٥٢–٠٦:٠١Z): بيتشال بالظبط صفوف الـbackfill الخمسة،
--    ومفيش قرار مالك بيتلمس.
--  • قاعدة جديدة 0193 و0196 بيتطبقوا في نفس الدفعة: صفوف الـbackfill بتاخد `created_at` بتاع صف القبول،
--    فكل قبول `amount_mismatch` قديم **هيفقد أكواده الدقيقة في نفس التشغيل** ويرجع للمراجعة.
--    الاتجاه آمن (البند يرجع يظهر وصف القبول بيفضل مرساة)، بس ده مقصود ومكتوب هنا مش مكتشف بعدين.
-- الصف الأصلي في `ledger_reconciliation_acceptances` بيفضل زي ما هو (مرساة تدقيق، مفيش صف بيتغيّر أو يتشال).
-- تنبيه لمن يقرا الملف بعدين: القبولات السبعة دي (٠٥:٥٢–٠٦:٠١Z) **اختبارات QA** على الستيدج، مش قرارات أحمد.
-- اللي بيتشال هنا صفوف اختبار كتبها الـbackfill، مفيش قرار مالك بيتلمس.
DROP TRIGGER ledger_reconciliation_acceptance_codes_no_update;
DROP TRIGGER ledger_reconciliation_acceptance_codes_no_delete;
DELETE FROM ledger_reconciliation_acceptance_codes WHERE code IN ('posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch') AND created_at < '2026-12-07T10:28:00.000Z' AND EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a WHERE a.id=ledger_reconciliation_acceptance_codes.acceptance_id AND a.issue='amount_mismatch');
CREATE TRIGGER ledger_reconciliation_acceptance_codes_no_update BEFORE UPDATE ON ledger_reconciliation_acceptance_codes
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_reconciliation_acceptance_codes_no_delete BEFORE DELETE ON ledger_reconciliation_acceptance_codes
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
-- الجدول المشتق بيتفضّى عشان يتعبّى من غير الأكواد اللي اتشالت، والعدّاد بيتحرّك فأول قراءة بتعيد الحساب.
DELETE FROM reconciliation_issues;
INSERT INTO settings(id,key,value_json,created_at,updated_at)
VALUES('01M8ZR2N6AAAAAAAAAAAAAAAAA','reconciliation.change_seq','1','2026-12-07T10:40:00.000Z','2026-12-07T10:40:00.000Z')
ON CONFLICT(key) DO UPDATE SET value_json=CAST(CAST(settings.value_json AS INTEGER)+1 AS TEXT),updated_at=excluded.updated_at;
