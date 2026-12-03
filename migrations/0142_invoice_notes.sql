-- 0142: ملاحظات داخلية على الفاتورة (الشاتر) — قرار أحمد (رِلي المنسق 1:40 ص، 4 Dec 2026).
-- قبل الميجريشن: مفيش جدول ملاحظات خالص؛ سجل الفاتورة كان أحداث audit_log بس.
-- بعده: الموظف المخوّل بصلاحية billing.notes (مستقلة عن أي صلاحية فلوس) يكتب ملاحظة على فاتورة صادرة،
-- والملاحظة تظهر في تيار السجل مع أحداث المستند. الجدول إضافي وبس: مفيش تعديل ولا حذف (append-only زي audit_log).
-- مفيش تعبئة رجعية: مفيش بيانات قديمة تتحول.
CREATE TABLE IF NOT EXISTS invoice_notes (
  id TEXT PRIMARY KEY NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoice_notes_invoice ON invoice_notes(invoice_id, created_at);
-- الملاحظة جزء من سجل التدقيق: ممنوع تتعدل بعد الكتابة (مفيش مسار تعديل ولا حذف في التطبيق،
-- والحذف بيتسيب لـ ON DELETE CASCADE لو الفاتورة نفسها اتحذفت من قاعدتها).
CREATE TRIGGER IF NOT EXISTS invoice_notes_no_update BEFORE UPDATE ON invoice_notes
BEGIN SELECT RAISE(ABORT,'invoice_note_immutable'); END;
