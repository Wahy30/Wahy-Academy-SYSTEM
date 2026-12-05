-- سجل الافتتاحيات إلحاقي: تصحيحه صف جديد مش تعديل. التريجر بيمنع أي UPDATE، وده اللي بيخلي الجدول
-- يستحق created_at/created_by بس (قاعدة أحمد 1 ديسمبر: الإلحاقي مالوش updated_*).
CREATE TRIGGER IF NOT EXISTS invoice_opening_balances_append_only
BEFORE UPDATE ON invoice_opening_balances
BEGIN
  SELECT RAISE(ABORT, 'invoice_opening_balances is append-only');
END;
