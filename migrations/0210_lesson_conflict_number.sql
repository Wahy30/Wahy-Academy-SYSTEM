-- ٠٢١٠ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم مقروء للتضارب — CONF/YYYY/NNNNN.
-- الرقم بيتولد وقت **الإدخال** بس (زيه زي SUB/INV/PAY)، ومسار إعادة الفتح (DO UPDATE) ميمسحوش:
-- تضارب اتقفل واتفتح تاني بيحتفظ بنفس الرقم. الفهرس فريد **جزئي** على غير الفاضي عشان الصفوف
-- اللي لسه من غير رقم (ترحيل قديم أو صف في نص الإنشاء) ماتتصادمش.
ALTER TABLE lesson_conflicts ADD COLUMN conflict_no TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_lesson_conflicts_conflict_no ON lesson_conflicts(conflict_no) WHERE conflict_no IS NOT NULL;

-- ملء الموجود: سنة القاهرة، والتسلسل بترتيب opened_at ثم id (نفس ترتيب الخطة).
-- idempotent: الشرط `conflict_no IS NULL` — تشغيله تاني مبيغيّرش أي رقم موجود ومبيضيفش أرقام جديدة.
UPDATE lesson_conflicts
SET conflict_no = 'CONF/' || substr(datetime(opened_at, '+2 hours'), 1, 4) || '/' ||
  substr('00000' || (
    SELECT COUNT(*) FROM lesson_conflicts c2
    WHERE substr(datetime(c2.opened_at, '+2 hours'), 1, 4) = substr(datetime(lesson_conflicts.opened_at, '+2 hours'), 1, 4)
      AND (c2.opened_at < lesson_conflicts.opened_at OR (c2.opened_at = lesson_conflicts.opened_at AND c2.id <= lesson_conflicts.id))
  ), -5)
WHERE conflict_no IS NULL;
