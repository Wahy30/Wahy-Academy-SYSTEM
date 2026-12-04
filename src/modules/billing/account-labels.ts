// أسماء الحسابات عربي — مصدر واحد للخادم والواجهة (دفعة التعريب: بند ٢ للحسابات، بند ٥ لتقارير الحسابات، بند ٧ لتبويب القيود).
// الكود النصي معرّف داخلي وممنوع يظهر على أي شاشة؛ ولو الحساب مش في الخريطة بنعرض الاسم المخزّن، ولو مفيش اسم «غير متاح».
export const ACCOUNT_LABELS: Record<string, string> = {
  bank: 'البنك', cash: 'النقدية', family_receivables: 'مدينو الرسوم الدراسية (الأسر)', receivable: 'مدينو الرسوم الدراسية (الأسر)', fx_clearing: 'تسوية تحويل العملة', payment_gateway_clearing: 'تسوية بوابة الدفع',
  opening_equity: 'رأس المال الافتتاحي', owner_current: 'حساب المالك الجاري', admin_pay: 'مرتبات الإدارة', fx_difference: 'أرباح وخسائر فروق العملة', gateway_fees: 'رسوم بوابات الدفع',
  other_expense: 'مصروفات أخرى', teacher_pay: 'مرتبات المدرسين', expense_payable: 'مصروفات مستحقة', family_credit: 'أرصدة دائنة للأسر (دفعات مقدمة)', salary_payable: 'مرتبات مستحقة',
  tax_payable: 'ضرايب مستحقة', tuition_revenue: 'إيراد الاشتراكات', tuition_returns: 'مردودات وخصومات الاشتراكات', discounts: 'الخصومات',
  // الأكواد الحقيقية في البذور (0031/0097) بأسمائها العربية (دفعة التعريب، بند ٢؛ وتسمية 4020 من مراجعة جيميناي 5:44 ص).
  gateway: 'مبالغ تحت التحصيل لدى بوابات الدفع', tuition: 'إيرادات الرسوم الدراسية', returns: 'مرتجعات ومسموحات الرسوم الدراسية',
  discount: 'خصم مسموح به', registration: 'إيرادات رسوم التسجيل', courses: 'إيرادات الدورات', training: 'إيرادات التدريب', materials: 'إيرادات المواد التعليمية', other_income: 'إيرادات أخرى',
  marketing: 'مصروفات تسويق أخرى', ads: 'مصروفات الإعلان والدعاية', bonuses: 'مكافآت وحوافز', charity: 'تبرعات', software: 'اشتراكات برامج وتقنية', tax: 'ضرائب ورسوم', commissions: 'عمولات المبيعات والإحالة',
};

/** اسم عربي للحساب من كوده، وبعده الاسم المخزّن، وبعده «غير متاح» — ممنوع الكود نفسه كبديل. */
export const accountLabel = (code: string | null | undefined, stored: string | null | undefined): string | null =>
  (code && ACCOUNT_LABELS[code]) || (stored && stored.trim()) || null;
