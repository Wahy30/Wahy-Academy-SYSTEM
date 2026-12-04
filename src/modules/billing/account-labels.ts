// أسماء الحسابات عربي — مصدر واحد للخادم والواجهة (دفعة التعريب: بند ٢ للحسابات، بند ٥ لتقارير الحسابات، بند ٧ لتبويب القيود).
// الكود النصي معرّف داخلي وممنوع يظهر على أي شاشة؛ ولو الحساب مش في الخريطة بنعرض الاسم المخزّن، ولو مفيش اسم «غير متاح».
export const ACCOUNT_LABELS: Record<string, string> = {
  bank: 'البنك', cash: 'النقدية', family_receivables: 'مديونية الأسر', receivable: 'مديونية الأسر', fx_clearing: 'تسوية تحويل العملة', payment_gateway_clearing: 'تسوية بوابة الدفع',
  opening_equity: 'حقوق الملكية الافتتاحية', owner_current: 'حساب المالك الجاري', admin_pay: 'مستحقات الإدارة', fx_difference: 'أرباح وخسائر فروق العملة', gateway_fees: 'رسوم بوابة الدفع',
  other_expense: 'مصروفات أخرى', teacher_pay: 'مستحقات المدرسين', expense_payable: 'مصروفات مستحقة', family_credit: 'رصيد الأسر الدائن', salary_payable: 'مرتبات مستحقة',
  tax_payable: 'ضرايب مستحقة', tuition_revenue: 'إيراد الاشتراكات', tuition_returns: 'مردودات وخصومات الاشتراكات', discounts: 'الخصومات',
  // الأكواد الحقيقية في البذور (0031/0097) بأسمائها العربية (دفعة التعريب، بند ٢؛ وتسمية 4020 من مراجعة جيميناي 5:44 ص).
  gateway: 'حساب بوابات الدفع المعلّق', tuition: 'إيراد التعليم', returns: 'مرتجعات ومسموحات الرسوم الدراسية',
  discount: 'خصم مسموح به', registration: 'رسوم تسجيل', courses: 'إيراد دورات', training: 'إيراد تدريب', materials: 'إيراد مواد', other_income: 'إيرادات أخرى',
  marketing: 'تسويق', ads: 'إعلانات', bonuses: 'مكافآت', charity: 'تبرعات', software: 'برامج واشتراكات', tax: 'ضرائب ورسوم حكومية', commissions: 'عمولات ومكافآت',
};

/** اسم عربي للحساب من كوده، وبعده الاسم المخزّن، وبعده «غير متاح» — ممنوع الكود نفسه كبديل. */
export const accountLabel = (code: string | null | undefined, stored: string | null | undefined): string | null =>
  (code && ACCOUNT_LABELS[code]) || (stored && stored.trim()) || null;
