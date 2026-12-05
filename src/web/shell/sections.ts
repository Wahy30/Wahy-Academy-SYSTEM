import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';

// أقسام الشل المشترك — المصدر المركزي الوحيد لتعريفات المنيوهات (بند 7 من مواصفة أحمد 5 ديسمبر 2026):
// الشجرة المعتمدة من أحمد حرفيًا. منيو ليها صب بتفتح منسدلة مستوى واحد، ومنيو من غير صب = رابط مباشر.
// شريط الحسابات بيطابق شجرة قسم المحاسبة في أودو 19 بالترتيب (مرجع أحمد 5 ديسمبر، اعتماد المنسق 3:06 م):
// البند اللي لسه مش مبني يفضل ظاهر (wip) ويفتح صفحة «قيد التنفيذ» بدل ما يختفي — الشكل الكامل من أول يوم.
// ممنوع تكرار الشجرة دي في أي ملف تاني.
export type SectionKey = 'dashboard' | 'sales' | 'education' | 'accounts' | 'reports' | 'settings';
export type MenuItem = { label: string; page?: Page; args?: PageArgs; /** بند «قيد التنفيذ»: slug فريد بيفتح #/wip/<slug> */ wip?: string; children?: MenuItem[] };
export type Section = { key: SectionKey; label: string; home: Page; items: MenuItem[]; settings?: MenuItem };

export const SECTIONS: Section[] = [
  // الداشبورد: مفيش منيوهات (الشجرة المعتمدة)
  { key: 'dashboard', label: 'الداشبورد', home: 'home', items: [] },
  {
    key: 'sales', label: 'المبيعات والعملاء', home: 'families', items: [
      { label: 'الأسر والعملاء', page: 'families' },
      { label: 'مراحل المبيعات', page: 'pipeline' },
      { label: 'المحادثات', children: [
        { label: 'المحادثات', page: 'conversations' },
        { label: 'الإرسال لشريحة', page: 'broadcasts' },
      ] },
      { label: 'التجارب', page: 'trials' },
      { label: 'المهام', page: 'tasks' },
    ],
  },
  {
    key: 'education', label: 'التعليم', home: 'teachers', items: [
      { label: 'المدرسين', page: 'teachers' },
      { label: 'الاشتراكات', page: 'subscriptions' },
      { label: 'الحصص', page: 'lessons' },
      { label: 'تقارير التقدم', page: 'progressReports' },
    ],
  },
  {
    key: 'accounts', label: 'الحسابات', home: 'billing', items: [
      // «لوحة البيانات» → رئيسية القسم (حاليًا الفواتير، وتتوجّه لداشبورد الحسابات أول ما توصل من المنفّذ)
      { label: 'لوحة البيانات', page: 'billing' },
      { label: 'العملاء', children: [
        { label: 'فواتير العملاء', page: 'billing' },
        // إضافة وهّابي معتمدة: في أودو زرار جوه شاشة الفواتير، عندنا بند ظاهر لحد ما الشاشة تتظبط
        { label: 'إصدار فاتورة', page: 'issueInvoice' },
        { label: 'إشعارات دائنة', wip: 'credit-notes' },
        { label: 'الدفعات', page: 'billing', args: { tab: 'payments' } },
        { label: 'المنتجات', page: 'prices' },
        { label: 'العملاء', wip: 'customers' }, // صفحة «الأسر والعملاء» موجودة تحت قسم المبيعات بصلاحياتها
      ] },
      { label: 'الموردون', children: [
        { label: 'الفواتير', wip: 'vendor-bills' },
        { label: 'الاستردادات', wip: 'vendor-refunds' },
        { label: 'الدفعات', wip: 'vendor-payments' },
        { label: 'المنتجات', wip: 'vendor-products' },
        { label: 'الموردون', wip: 'vendors' },
      ] },
      { label: 'المحاسبة', children: [
        { label: 'العمليات', page: 'ledgerTreasury' }, // أقرب صفحة لحركة الحسابات عندنا
        { label: 'فود اليومية', wip: 'journal-entries' },
        { label: 'الأصول والالتزامات', wip: 'assets-liabilities' },
        { label: 'أصول', wip: 'assets' },
        { label: 'الفروض', wip: 'loans' },
        { label: 'جاري الشريك', wip: 'partner-current' },
        { label: 'تسوية', wip: 'reconcile' },
        { label: 'الإقرارات الضريبية', wip: 'tax-returns' },
        { label: 'شروط الإغلاق', wip: 'closing-terms' },
      ] },
      { label: 'مراجعة', children: [
        { label: 'التسوية', wip: 'review-reconcile' },
        { label: 'عناصر اليومية', wip: 'journal-items' },
        { label: 'سجل المراجعة', page: 'ledgerAudit' },
        { label: 'تدقيق دفتر اليومية', wip: 'journal-audit' },
        { label: 'تدقيق', wip: 'audit' },
        { label: 'ملفات العمل', wip: 'work-files' },
        { label: 'المطابقة', wip: 'matching' },
        { label: 'التسويات', wip: 'reconciliations' },
        { label: 'المحتوى', wip: 'review-content' },
        { label: 'تقسيم المحتوى', wip: 'content-split' },
        { label: 'القيود', wip: 'review-entries' },
        { label: 'الفروض التجريبية', wip: 'demo-loans' },
        { label: 'فروق العملات غير المحققة', wip: 'unrealized-fx' },
        { label: 'الإيرادات المؤجلة', wip: 'deferred-revenue' },
        { label: 'النفقات المؤجلة', wip: 'deferred-expenses' },
        { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
        { label: 'الفواتير المستحقة الدفع', page: 'corrections' },
        { label: 'تم إصدار الفاتورة ولم يتم استلام الدفع', wip: 'issued-unpaid' },
        { label: 'الفواتير الصادرة', wip: 'issued-invoices' },
        { label: 'الفواتير الموثقة ولم يتم تسليمها', wip: 'documented-undelivered' },
      ] },
      { label: 'إعداد التقارير', children: [
        { label: 'فحص الحساب', wip: 'account-review' },
        { label: 'الميزانية العمومية', wip: 'balance-sheet' },
        { label: 'الأرباح والخسائر', wip: 'profit-loss' },
        { label: 'كشف التدفقات النقدية', wip: 'cash-flow' },
        { label: 'دفتر اليومية', wip: 'journal-report' },
        { label: 'جدول الإهلاك', wip: 'depreciation-schedule' },
        { label: 'دفتر الأستاذ', wip: 'rep-ledger' },
        { label: 'ميزان المراجعة', wip: 'trial-balance' },
        { label: 'دفتر الأستاذ العام', wip: 'general-ledger' },
        { label: 'دفتر الشركات', wip: 'companies-ledger' },
        { label: 'كشف حساب العميل', wip: 'customer-statement' },
        { label: 'المدينون المتأخرون', page: 'corrections' }, // فواتير الأسر المتأخرة عندنا
        { label: 'حسابات دائمة متأخرة', wip: 'aged-payables' },
        { label: 'الضرائب والشؤون المالية', wip: 'tax-finance' },
        { label: 'التقرير الضريبي', wip: 'tax-report' },
        { label: 'التقرير المالي', page: 'ledgerReports' },
        { label: 'الإدارة', wip: 'rep-management' },
        { label: 'تحليل الفواتير', wip: 'invoice-analysis' },
        { label: 'تحليل التدفقات النقدية', wip: 'cashflow-analysis' },
        { label: 'تقرير تحليلي', wip: 'analytic-report' },
        { label: 'الملخص التنفيذي', wip: 'executive-summary' },
        { label: 'تحليل الفروض', wip: 'loan-analysis' },
        // «United States 1099 Report» اتشالت بقرار المنسق 5 ديسمبر: إقرار IRS أمريكي مالوش معنى لأكاديمية في مصر
      ] },
      { label: 'البيانات', children: [
        { label: 'الإعدادات', page: 'financeSettings' },
        { label: 'المدفوعات غير المنتظمة', wip: 'irregular-payments' },
        { label: 'المحاسبة', wip: 'cfg-accounting' },
        { label: 'شجرة الحسابات', page: 'ledgerAccounts' },
        { label: 'الضرائب', wip: 'cfg-taxes' },
        { label: 'دفتر اليومية', wip: 'cfg-journal' },
        { label: 'الحسابات', wip: 'cfg-accounts' },
        { label: 'الأصول المالية', wip: 'financial-assets' },
        { label: 'دفتر الأستاذ المتعدد', wip: 'multi-ledger' },
        { label: 'المدفوعات', wip: 'cfg-payments' },
        { label: 'نماذج الاستهلاك', wip: 'depreciation-models' },
        { label: 'أنواع الإيرادات', wip: 'revenue-types' },
        { label: 'تذكيرات الفاتورة', page: 'billing', args: { tab: 'requests' } }, // آلية التذكير بالدفع عندنا
        { label: 'العملة', page: 'exchangeRates' },
        // إضافة وهّابي معتمدة تحت «العملة»
        { label: 'مصدر سعر الصرف', page: 'fxSettings' },
        { label: 'شروط السداد', wip: 'payment-terms' },
        { label: 'نماذج المنتجات', wip: 'product-templates' },
      ] },
      // بنود وهّابي مش موجودة في أودو — بعد الستة (اعتماد المنسق 5 ديسمبر 3:06 م)
      { label: 'المصروفات', page: 'expenses' },
      { label: 'المرتبات', children: [
        { label: 'المرتبات', page: 'payroll' },
        { label: 'استحقاقات المدرسين', page: 'payrollRead' },
        { label: 'مرتباتي', page: 'payrollOwn' },
      ] },
    ],
    settings: { label: 'الإعدادات المالية', page: 'financeSettings' },
  },
  {
    key: 'reports', label: 'التقارير', home: 'reports', items: [
      { label: 'التقارير', page: 'reports' },
      { label: 'لوحة القرارات', page: 'decisionMetrics' },
    ],
  },
  {
    key: 'settings', label: 'الإعدادات', home: 'settings', items: [
      { label: 'الإعدادات', page: 'settings' },
      { label: 'المستخدمين', page: 'users' },
      { label: 'صحة السيستم', page: 'systemHealth' },
      { label: 'الاستيراد', page: 'imports' },
      { label: 'حسابي', page: 'account' },
    ],
  },
];

const tabOf = (args: PageArgs | undefined) => (args?.tab ?? '');
/** نفس الصفحة بنفس التاب — التاب جزء من هوية البند (المدفوعات ≠ الفواتير وإن كانا نفس الصفحة).
 *  بند wip بيطابق مسار #/wip/<slug> بالـslug اللي في خانة familyId. */
export const sameItem = (item: MenuItem, page: Page, args: PageArgs, familyId?: string) =>
  (item.page !== undefined && item.page === page && tabOf(item.args) === tabOf(args))
  || (item.wip !== undefined && page === 'wip' && item.wip === familyId);
/** البند أو أي ولد فيه بيطابق المسار الحالي — عشان المجموعة المفتوحة تتعلّم كنشطة. */
export const itemMatches = (item: MenuItem, page: Page, args: PageArgs, familyId?: string): boolean =>
  sameItem(item, page, args, familyId) || (item.children ?? []).some(c => itemMatches(c, page, args, familyId));
/** كل الصفحات اللي تحت بند (للتنقّل المباشر وقائمة كل الصفحات المخفية). بنود wip مالهاش صفحة فمابتدخلش. */
export const itemPages = (item: MenuItem): MenuItem[] => item.page ? [item] : (item.children ?? []).flatMap(itemPages);

/** القسم اللي الصفحة الحالية بتاعته — بالتاب الأول لو الصفحة مكررة في أكتر من عنصر. */
export function sectionForRoute(page: Page, args: PageArgs, familyId?: string): Section {
  const exact = SECTIONS.find(s => s.items.some(i => itemMatches(i, page, args, familyId)));
  if (exact) return exact;
  return SECTIONS.find(s => s.items.some(i => itemPages(i).some(l => l.page === page)) || s.settings?.page === page) ?? SECTIONS[0]!;
}
/** بند «قيد التنفيذ» بالـslug بتاعه — للتوجيه المباشر (#/wip/<slug>) وقاعدة صلاحيته (قراءة قسمه). */
export function wipOwner(slug: string | undefined): { section: Section; item: MenuItem } | null {
  if (!slug) return null;
  for (const section of SECTIONS) {
    for (const it of section.items) {
      if (it.wip === slug) return { section, item: it };
      const child = (it.children ?? []).find(c => c.wip === slug);
      if (child) return { section, item: child };
    }
  }
  return null;
}
/** منيوهات القسم المسموحة للحساب: البنود المبنية الممنوعة بتتشال، والمجموعة اللي كل ولادها ممنوعين بتتشال.
 *  بنود «قيد التنفيذ» بتظهر لأي حد يقدر يفتح القسم نفسه (قرار المنسق 5 ديسمبر: الشكل الكامل من أول يوم). */
export function visibleItems(me: Me, section: Section): MenuItem[] {
  const canSection = canOpenPage(me, section.home);
  const childVisible = (c: MenuItem) => (c.page ? canOpenPage(me, c.page) : !!c.wip && canSection);
  return section.items.flatMap(item => {
    if (item.page || item.wip) return childVisible(item) ? [item] : [];
    const children = (item.children ?? []).filter(childVisible);
    return children.length ? [{ ...item, children }] : [];
  });
}
export const sectionSettings = (me: Me, section: Section) => (section.settings && canOpenPage(me, section.settings.page!) ? section.settings : null);
