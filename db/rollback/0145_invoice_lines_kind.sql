-- رجوع 0145: يشيل عمود نوع البند. آمن لأن الإصدار الأول مابيعتمدش عليه في أي حساب أو ترحيل.
ALTER TABLE invoice_lines DROP COLUMN kind;
