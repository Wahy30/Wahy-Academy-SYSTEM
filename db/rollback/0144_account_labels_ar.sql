-- رجوع 0144 (يدوي، مش بيتطبق تلقائيًا): بيرجّع الأسماء الإنجليزية المزروعة أصلًا في 0031/0097.
-- الأكواد والأنواع مش بتتلمس في الاتجاهين. أسماء الفئات عمرها ما اتغيرت في 0144، فمفيش رجوع ليها.
UPDATE ledger_accounts SET label = CASE code
  WHEN 'cash' THEN 'Cash' WHEN 'bank' THEN 'Bank' WHEN 'gateway' THEN 'Payment gateway clearing'
  WHEN 'fx_clearing' THEN 'FX conversion clearing' WHEN 'receivable' THEN 'Family receivables'
  WHEN 'salary_payable' THEN 'Salary payable' WHEN 'expense_payable' THEN 'Expense payable'
  WHEN 'tax_payable' THEN 'Tax payable' WHEN 'family_credit' THEN 'Family credit / advances'
  WHEN 'opening_equity' THEN 'Opening equity' WHEN 'owner_current' THEN 'Owner current account'
  WHEN 'tuition' THEN 'Tuition revenue' WHEN 'returns' THEN 'Tuition returns / credit notes'
  WHEN 'discount' THEN 'Discounts' WHEN 'registration' THEN 'Registration fees'
  WHEN 'courses' THEN 'Courses and private lessons' WHEN 'training' THEN 'Training'
  WHEN 'materials' THEN 'Books and materials' WHEN 'other_income' THEN 'Other income'
  WHEN 'teacher_pay' THEN 'Teacher compensation' WHEN 'admin_pay' THEN 'Administration salaries'
  WHEN 'ads' THEN 'Advertising' WHEN 'commissions' THEN 'Sales commissions and referrals'
  WHEN 'other_expense' THEN 'Other expense' WHEN 'gateway_fees' THEN 'Gateway and bank fees'
  WHEN 'fx_difference' THEN 'FX conversion difference' WHEN 'marketing' THEN 'Marketing production'
  WHEN 'bonuses' THEN 'Bonuses' WHEN 'charity' THEN 'Charity / zakat (if applicable)'
  WHEN 'software' THEN 'Software and platforms' WHEN 'tax' THEN 'Tax expense'
  ELSE label END;
