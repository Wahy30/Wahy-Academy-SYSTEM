-- 0144: أسماء الحسابات وفئات المصروفات عربي في البيانات نفسها — قرار أحمد (رِلي المنسق 6:03 ص، 4 Dec 2026).
-- قبل: الأسماء المزروعة إنجليزي (Cash, Family receivables, Tuition revenue, …)؛ التعريب كان mapping في الواجهة بس،
-- فأي تقرير أو تصدير أو شاشة بتقرا من الداتا كان بيطلع إنجليزي.
-- بعده: label عربي في ledger_accounts (الـ31 حساب).
-- الأكواد النصية (cash, bank, …) ما اتلمستش خالص: مفاتيح منطق مش عرض. النوع (account_type) زي ما هو.
-- فئات المصروفات مش بتتعرب في الداتا: تاريخ الفئات append-only (trigger بيمنع أي UPDATE)، ولو أضفنا نسخة عربي جديدة
-- بتدي version جديد فكل سطر قيد بيشاور على النسخة القديمة (fv_*_1) هيرفضه ledger_line_insert_guard اللي بيشترط
-- إن category_version_id تكون أحدث نسخة. فأسماء الفئات بتفضل عربي من خريطة الواجهة (src/web/account-labels.ts).
-- الرجوع (rollback) اليدوي في db/rollback/0144_account_labels_ar.sql — بيرجّع الأسماء الإنجليزية،
-- وترتيب الرجوع: 0144 الأول ثم 0143 (0143 بيشيل عمود number اللي الشاشة بتعرضه).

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
  WHEN 'training' THEN 'التدريب' -- التدريب مصروف في النظام (5130)، مش إيراد — قرار أحمد 6:46 ص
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
