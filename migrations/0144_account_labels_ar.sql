-- 0144: أسماء الحسابات وفئات المصروفات عربي في البيانات نفسها — قرار أحمد (رِلي المنسق 6:03 ص، 4 Dec 2026).
-- قبل: الأسماء المزروعة إنجليزي (Cash, Family receivables, Tuition revenue, …)؛ التعريب كان mapping في الواجهة بس،
-- فأي تقرير أو تصدير أو شاشة بتقرا من الداتا كان بيطلع إنجليزي.
-- بعده: label عربي في ledger_accounts وفي أحدث نسخة من financial_category_history.
-- الأكواد النصية (cash, bank, …) ما اتلمستش خالص: مفاتيح منطق مش عرض. النوع (account_type) زي ما هو.
-- تاريخ الفئات append-only (trigger بيمنع أي UPDATE)، فالتعريب بيتم بإضافة نسخة جديدة (version+1) لكل فئة؛
-- النسخ القديمة بتفضل زي ما هي كسجل، وأحدث نسخة هي اللي بقت عربي.
-- الرجوع (rollback) اليدوي في db/rollback/0144_account_labels_ar.sql — بيرجّع الأسماء الإنجليزية.

-- 1) الحسابات: الـ31 حساب كلهم.
UPDATE ledger_accounts SET label = CASE code
  WHEN 'cash' THEN 'النقدية'
  WHEN 'bank' THEN 'البنك'
  WHEN 'gateway' THEN 'مبالغ تحت التحصيل لدى بوابات الدفع'
  WHEN 'fx_clearing' THEN 'تسوية تحويل العملة'
  WHEN 'receivable' THEN 'مدينو الرسوم الدراسية (الأسر)'
  WHEN 'salary_payable' THEN 'مرتبات مستحقة'
  WHEN 'expense_payable' THEN 'مصروفات مستحقة'
  WHEN 'tax_payable' THEN 'ضرائب مستحقة'
  WHEN 'family_credit' THEN 'أرصدة دائنة للأسر (دفعات مقدمة)'
  WHEN 'opening_equity' THEN 'رأس المال الافتتاحي'
  WHEN 'owner_current' THEN 'حساب المالك الجاري'
  WHEN 'tuition' THEN 'إيرادات الرسوم الدراسية'
  WHEN 'returns' THEN 'مرتجعات ومسموحات الرسوم الدراسية'
  WHEN 'discount' THEN 'خصم مسموح به'
  WHEN 'registration' THEN 'إيرادات رسوم التسجيل'
  WHEN 'courses' THEN 'إيرادات الدورات'
  WHEN 'training' THEN 'إيرادات التدريب'
  WHEN 'materials' THEN 'إيرادات المواد التعليمية'
  WHEN 'other_income' THEN 'إيرادات أخرى'
  WHEN 'teacher_pay' THEN 'مرتبات المدرسين'
  WHEN 'admin_pay' THEN 'مرتبات الإدارة'
  WHEN 'ads' THEN 'مصروفات الإعلان والدعاية'
  WHEN 'commissions' THEN 'عمولات المبيعات والإحالة'
  WHEN 'other_expense' THEN 'مصروفات أخرى'
  WHEN 'gateway_fees' THEN 'رسوم بوابات الدفع'
  WHEN 'fx_difference' THEN 'أرباح وخسائر فروق العملة'
  WHEN 'marketing' THEN 'مصروفات تسويق أخرى'
  WHEN 'bonuses' THEN 'مكافآت وحوافز'
  WHEN 'charity' THEN 'تبرعات'
  WHEN 'software' THEN 'اشتراكات برامج وتقنية'
  WHEN 'tax' THEN 'ضرائب ورسوم'
  ELSE label END;

-- 2) فئات المصروفات: تاريخ الفئات append-only (trigger ledger_financial_category_history_no_rewrite بيمنع أي UPDATE)،
-- فالتعريب بيتم بنسخة جديدة (version+1) بنفس الحساب ونفس حالة التفعيل، والنسخ القديمة تفضل سجل إنجليزي زي ما هي.
INSERT INTO financial_category_history(id, category_id, version, label, account_id, active, created_at, created_by)
SELECT 'fv_ar_' || c.code || '_' || (h.version + 1), c.id, h.version + 1,
  CASE c.code
    WHEN 'teacher_pay' THEN 'مرتبات المدرسين'
    WHEN 'admin_pay' THEN 'مرتبات الإدارة'
    WHEN 'ads' THEN 'مصروفات الإعلان والدعاية'
    WHEN 'marketing' THEN 'مصروفات تسويق أخرى'
    WHEN 'commissions' THEN 'عمولات المبيعات والإحالة'
    WHEN 'bonuses' THEN 'مكافآت وحوافز'
    WHEN 'charity' THEN 'تبرعات'
    WHEN 'software' THEN 'اشتراكات برامج وتقنية'
    WHEN 'tax' THEN 'ضرائب ورسوم'
    WHEN 'other_expense' THEN 'مصروفات أخرى'
    WHEN 'gateway_fees' THEN 'رسوم بوابات الدفع'
    WHEN 'fx_difference' THEN 'أرباح وخسائر فروق العملة'
    WHEN 'courses' THEN 'إيرادات الدورات'
    WHEN 'materials' THEN 'إيرادات المواد التعليمية'
    WHEN 'training' THEN 'إيرادات التدريب'
    WHEN 'other_income' THEN 'إيرادات أخرى'
    WHEN 'discount' THEN 'خصم مسموح به'
    WHEN 'registration' THEN 'إيرادات رسوم التسجيل'
    WHEN 'tuition' THEN 'إيرادات الرسوم الدراسية'
    WHEN 'returns' THEN 'مرتجعات ومسموحات الرسوم الدراسية'
    ELSE NULL END,
  h.account_id, h.active, '2026-12-04T00:00:00.000Z', 'system:migration_0144'
FROM financial_categories c
JOIN financial_category_history h ON h.category_id = c.id
  AND h.version = (SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id = c.id)
WHERE CASE c.code
    WHEN 'teacher_pay' THEN 1 WHEN 'admin_pay' THEN 1 WHEN 'ads' THEN 1 WHEN 'marketing' THEN 1
    WHEN 'commissions' THEN 1 WHEN 'bonuses' THEN 1 WHEN 'charity' THEN 1 WHEN 'software' THEN 1
    WHEN 'tax' THEN 1 WHEN 'other_expense' THEN 1 WHEN 'gateway_fees' THEN 1 WHEN 'fx_difference' THEN 1
    WHEN 'courses' THEN 1 WHEN 'materials' THEN 1 WHEN 'training' THEN 1 WHEN 'other_income' THEN 1
    WHEN 'discount' THEN 1 WHEN 'registration' THEN 1 WHEN 'tuition' THEN 1 WHEN 'returns' THEN 1
    ELSE 0 END = 1;
