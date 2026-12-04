// أسماء الحسابات عربي — مصدر واحد للخادم والواجهة (دفعة التعريب: بند ٢ للحسابات، بند ٥ لتقارير الحسابات، بند ٧ لتبويب القيود).
// الكود النصي معرّف داخلي وممنوع يظهر على أي شاشة؛ ولو الحساب مش في الخريطة بنعرض الاسم المخزّن، ولو مفيش اسم «غير متاح».
export const ACCOUNT_LABELS: Record<string, string> = {
  bank: 'البنك', cash: 'النقدية', family_receivables: 'مدينو الرسوم الدراسية (الأسر)', receivable: 'مدينو الرسوم الدراسية (الأسر)', fx_clearing: 'تسوية تحويل العملة', payment_gateway_clearing: 'تسوية بوابة الدفع',
  opening_equity: 'رأس المال الافتتاحي', owner_current: 'حساب المالك الجاري', admin_pay: 'مرتبات الإدارة', fx_difference: 'أرباح وخسائر فروق العملة', gateway_fees: 'رسوم بوابات الدفع',
  other_expense: 'مصروفات أخرى', teacher_pay: 'مرتبات المدرسين', expense_payable: 'مصروفات مستحقة', family_credit: 'رصيد أسر مقدم', salary_payable: 'مرتبات مستحقة',
  tax_payable: 'ضرائب مستحقة', tuition_revenue: 'إيراد الاشتراكات', tuition_returns: 'مردودات وخصومات الاشتراكات', discounts: 'الخصومات',
  // الأكواد الحقيقية في البذور (0031/0097) بأسمائها العربية (دفعة التعريب، بند ٢؛ وتسمية 4020 من مراجعة جيميناي 5:44 ص).
  gateway: 'مبالغ تحت التحصيل لدى بوابات الدفع', tuition: 'إيرادات الرسوم الدراسية', returns: 'إشعارات دائنة للرسوم',
  discount: 'خصم مسموح به', registration: 'إيرادات رسوم التسجيل', courses: 'إيرادات الدورات', training: 'التدريب', materials: 'إيرادات المواد التعليمية', other_income: 'إيرادات أخرى',
  marketing: 'مصروفات تسويق أخرى', ads: 'مصروفات الإعلان والدعاية', bonuses: 'مكافآت وحوافز', charity: 'تبرعات', software: 'اشتراكات برامج وتقنية', tax: 'ضرائب ورسوم', commissions: 'عمولات المبيعات والإحالة',
};

/** اسم عربي للحساب من كوده، وبعده الاسم المخزّن، وبعده «غير متاح» — ممنوع الكود نفسه كبديل. */
export const accountLabel = (code: string | null | undefined, stored: string | null | undefined): string | null =>
  (code && ACCOUNT_LABELS[code]) || (stored && stored.trim()) || null;

/** أسماء فئات المصروفات عربي من الكود — الخادم بيستخدمها قبل أي اسم مخزّن في financial_category_history.
 * تاريخ الفئات append-only والـtrigger بيشترط إن سطر القيد يشاور على أحدث نسخة، فمينفعش نعرّبها في الداتا؛
 * التعريب بيحصل هنا مرة واحدة على حدود الاستجابة، فأي شاشة أو تصدير بياخد من الخادم بيطلع عربي. */
export const CATEGORY_LABELS: Record<string, string> = {
  teacher_pay: 'مرتبات المدرسين', admin_pay: 'مرتبات الإدارة', ads: 'مصروفات الإعلان والدعاية', marketing: 'مصروفات تسويق أخرى',
  commissions: 'عمولات المبيعات والإحالة', bonuses: 'مكافآت وحوافز', charity: 'تبرعات', software: 'اشتراكات برامج وتقنية',
  tax: 'ضرائب ورسوم', other_expense: 'مصروفات أخرى', gateway_fees: 'رسوم بوابات الدفع', fx_difference: 'أرباح وخسائر فروق العملة',
  courses: 'إيرادات الدورات', materials: 'إيرادات المواد التعليمية', training: 'التدريب', other_income: 'إيرادات أخرى',
  discount: 'خصم مسموح به', registration: 'إيرادات رسوم التسجيل', tuition: 'إيرادات الرسوم الدراسية', returns: 'إشعارات دائنة للرسوم',
};

/** اسم عربي لفئة من كودها، وبعده الاسم المخزّن، وبعده null (الشاشة بتعرض «غير متاح») — ممنوع الكود نفسه كبديل. */
export const categoryLabel = (code: string | null | undefined, stored: string | null | undefined): string | null =>
  (code && CATEGORY_LABELS[code]) || (stored && stored.trim()) || null;

/** «الرقم + مسافة + الاسم» — الشكل المعتمد لعرض أي حساب (قرار أحمد 7:46 ص). لو مفيش رقم، الاسم لوحده. */
export const numberedLabel = (number: string | null | undefined, label: string | null | undefined): string | null => {
  const name = label && label.trim() ? label.trim() : null;
  if (!name) return null;
  return number && number.trim() ? number.trim() + ' ' + name : name;
};
