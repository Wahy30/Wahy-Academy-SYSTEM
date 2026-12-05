-- تعديل الفاتورة (5 ديسمبر 2026): الحقول النصية الآمنة القابلة للتعديل بعد الإصدار.
-- ملاحظة داخلية وشروط وأحكام: نص حر على المستند، مالوش أثر محاسبي — مش مبلغ ولا تاريخ ولا حالة.
-- تاريخ الفاتورة مش هنا: العمود موجود من 0161، وحارسه billing_invoice_date_immutable بيقفل تعديله بعد الترحيل.
ALTER TABLE invoices ADD COLUMN internal_note TEXT;
ALTER TABLE invoices ADD COLUMN terms TEXT;
