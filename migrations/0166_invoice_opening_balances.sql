-- أرصدة افتتاحية لكل فاتورة قبل تاريخ الانتقال (قرار أحمد 5 ديسمبر): المتبقي في 2026-12-01، مدين 1040 ذمم / دائن 3010 رأس المال الافتتاحي.
-- الجدول ده هو ضمان منع التكرار: مفتاح أساسي على invoice_id، فمستحيل يتسجل افتتاحي مرتين لنفس الفاتورة حتى لو الخدمة اتنادت مرتين.
CREATE TABLE IF NOT EXISTS invoice_opening_balances (
  invoice_id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount INTEGER NOT NULL,
  journal_id TEXT NOT NULL,
  posting_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoice_opening_balances_family ON invoice_opening_balances(family_id);
