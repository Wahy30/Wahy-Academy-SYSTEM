-- رجوع 0144 (يدوي، مش بيتطبق تلقائيًا): بيرجّع الأسماء الإنجليزية المزروعة أصلًا في 0031/0097.
-- الأكواد والأنواع مش بتتلمس في الاتجاهين.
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
-- تاريخ الفئات append-only: الرجوع كمان بنسخة جديدة (version+1) بالأسماء الإنجليزية، مش بتعديل النسخة الحالية.
INSERT INTO financial_category_history(id, category_id, version, label, account_id, active, created_at, created_by)
SELECT 'fv_rb_' || c.code || '_' || (h.version + 1), c.id, h.version + 1,
  CASE c.code
    WHEN 'teacher_pay' THEN 'Teacher compensation' WHEN 'admin_pay' THEN 'Administration salaries'
    WHEN 'ads' THEN 'Advertising' WHEN 'marketing' THEN 'Marketing production'
    WHEN 'commissions' THEN 'Sales commissions and referrals' WHEN 'bonuses' THEN 'Bonuses'
    WHEN 'charity' THEN 'Charity / zakat (if applicable)' WHEN 'software' THEN 'Software and platforms'
    WHEN 'tax' THEN 'Tax expense' WHEN 'other_expense' THEN 'Other expense'
    WHEN 'gateway_fees' THEN 'Gateway and bank fees' WHEN 'fx_difference' THEN 'FX conversion difference'
    WHEN 'courses' THEN 'Courses and private lessons' WHEN 'materials' THEN 'Books and materials'
    WHEN 'training' THEN 'Training' WHEN 'other_income' THEN 'Other income' WHEN 'discount' THEN 'Discounts'
    WHEN 'registration' THEN 'Registration fees' WHEN 'tuition' THEN 'Tuition revenue'
    WHEN 'returns' THEN 'Tuition returns / credit notes'
    ELSE NULL END,
  h.account_id, h.active, '2026-12-04T00:00:00.000Z', 'system:rollback_0144'
FROM financial_categories c
JOIN financial_category_history h ON h.category_id = c.id
  AND h.version = (SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id = c.id)
WHERE c.code IN ('teacher_pay','admin_pay','ads','marketing','commissions','bonuses','charity','software','tax','other_expense','gateway_fees','fx_difference','courses','materials','training','other_income','discount','registration','tuition','returns');
