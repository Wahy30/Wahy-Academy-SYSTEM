// أسماء الحسابات بقت من الداتا (ledger_accounts.label، ميجريشن 0144) — مفيش خريطة أسماء في الواجهة ولا في الخادم.
// اللي فاضل هنا: تعريب فئات المصروفات (تاريخها append-only فمينفعش يتعرب في الداتا) + شكل «الرقم والاسم».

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
