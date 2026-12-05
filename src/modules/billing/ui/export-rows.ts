/**
 * صفوف تصدير CSV لشاشة الفواتير: نفس الصفوف اللي على الشاشة بعد الفلتر، وقايمة واحدة بس.
 * عيب QA 5 ديسمبر: التصدير كان بيجمع صفحة الفواتير + صفحة المسودات (160 صف) وبيتجاهل الفلتر.
 * فلتر «مسودات» بيصدّر صفحة المسودات، وأي فلتر تاني بيصدّر جدول الفواتير المفلتر.
 */
export function exportRowsFor<T>(status: string, invoiceRows: T[], draftWindow: T[]): T[] {
  return status === 'draft' ? draftWindow : invoiceRows;
}
