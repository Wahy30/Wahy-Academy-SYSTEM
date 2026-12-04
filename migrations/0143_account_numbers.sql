-- 0143: رقم محاسبي لكل حساب في دفتر الحسابات — قرار أحمد (رِلي المنسق 5:41 ص، 4 Dec 2026).
-- قبل: ledger_accounts فيه id وcode نصي وlabel بس؛ الشاشة كانت بتعرض الكود الإنجليزي (bank, cash, …).
-- بعده: عمود number (نص، فريد، مفهرس) بيتعرض في عمود «الكود»، والكود النصي يفضل داخلي.
-- ترتيب الرجوع: 0144 الأول ثم 0143 (شوف db/rollback/0143_account_numbers.sql وdb/rollback/0144_account_labels_ar.sql).
-- إضافي وبس: مفيش تعديل ولا حذف لأي صف؛ الحسابات اللي مش في التقسيم القياسي بتفضل من غير رقم (تظهر «غير متاح»)
-- لحد ما يتقرر لها رقم — مفيش أرقام مخترعة.
ALTER TABLE ledger_accounts ADD COLUMN number TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_accounts_number ON ledger_accounts(number) WHERE number IS NOT NULL;

-- التقسيم القياسي المعتمد: 1000 أصول / 2000 التزامات / 3000 حقوق ملكية / 4000 إيرادات / 5000 مصروفات.
-- الأكواد دي هي الموجودة فعلًا في البذور (0031/0097): cash, bank, gateway, receivable, family_credit, salary_payable,
-- expense_payable, tax_payable, opening_equity, owner_current, fx_clearing, fx_difference, teacher_pay, admin_pay, ads,
-- marketing, commissions, bonuses, charity, courses, discount, gateway_fees, materials, other_expense, other_income,
-- registration, returns, software, tax, training, tuition.
UPDATE ledger_accounts SET number = CASE code
  -- 1000 الأصول
  WHEN 'cash' THEN '1010'
  WHEN 'bank' THEN '1020'
  WHEN 'gateway' THEN '1030'
  WHEN 'receivable' THEN '1040'
  -- 1050 بدل 1100: الطبقة 1 متصلة بفجوة 10 زي باقي الطبقات — قرار أحمد (رِلي المنسق 6:49 ص).
  WHEN 'fx_clearing' THEN '1050'
  -- 2000 الالتزامات
  WHEN 'salary_payable' THEN '2010'
  WHEN 'expense_payable' THEN '2020'
  WHEN 'tax_payable' THEN '2030'
  WHEN 'family_credit' THEN '2040'
  -- 3000 حقوق الملكية
  WHEN 'opening_equity' THEN '3010'
  WHEN 'owner_current' THEN '3020'
  -- 4000 الإيرادات
  WHEN 'tuition' THEN '4010'
  WHEN 'returns' THEN '4020' -- مرتجعات ومسموحات الرسوم الدراسية
  WHEN 'discount' THEN '4030'
  WHEN 'registration' THEN '4040'
  WHEN 'courses' THEN '4050'
  WHEN 'materials' THEN '4060'
  WHEN 'other_income' THEN '4070'
  -- 4080 محجوز ومش مستخدم (حساب إيراد مستقبلي) — قرار أحمد (رِلي المنسق 6:46 ص).
  -- 5000 المصروفات
  WHEN 'teacher_pay' THEN '5010'
  WHEN 'admin_pay' THEN '5020'
  WHEN 'ads' THEN '5030'
  WHEN 'commissions' THEN '5040'
  WHEN 'other_expense' THEN '5050'
  WHEN 'gateway_fees' THEN '5060'
  -- 5070 «أرباح وخسائر فروق العملة»: نوعه expense في النظام فخد رقم مصروفات مش 3040 — قرار أحمد (رِلي المنسق 5:43 ص و5:48 ص).
  WHEN 'fx_difference' THEN '5070'
  WHEN 'marketing' THEN '5080'
  WHEN 'bonuses' THEN '5090'
  WHEN 'charity' THEN '5100'
  WHEN 'software' THEN '5110'
  WHEN 'tax' THEN '5120'
  -- «التدريب» مصروف في النظام مش إيراد، فمكانه الطبقة 5 — قرار أحمد (رِلي المنسق 6:46 ص).
  WHEN 'training' THEN '5130'
  ELSE NULL END
WHERE number IS NULL;
