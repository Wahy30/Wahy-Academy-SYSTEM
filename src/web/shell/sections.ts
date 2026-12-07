import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';

// أقسام الشل المشترك — المصدر المركزي الوحيد لتعريفات المنيوهات (بند 7 من مواصفة أحمد 5 ديسمبر 2026):
// الشجرة المعتمدة من أحمد حرفيًا. منيو ليها صب بتفتح منسدلة مستوى واحد، ومنيو من غير صب = رابط مباشر.
// شريط الحسابات بيطابق شجرة قسم المحاسبة في أودو 19 بالترتيب (مرجع أحمد 5 ديسمبر، اعتماد المنسق 3:06 م):
// ممنوع تكرار الشجرة دي في أي ملف تاني.
export type SectionKey = 'dashboard' | 'sales' | 'education' | 'accounts' | 'reports' | 'settings';
export type MenuItem = { label: string; page?: Page; args?: PageArgs; children?: MenuItem[] };
/** icon: اسم ملف الأيقونة في public/launcher-icons و public/nav (مفتاح ثابت، مش الاسم العربي). */
export type Section = { key: SectionKey; label: string; home: Page; icon: string; items: MenuItem[]; settings?: MenuItem };

// مفتاح React لأي بند منيو — المصدر الوحيد (6 ديسمبر 2026). كان (page + tab) وبس، وبندين
// بيوصلوا لنفس الصفحة في نفس المجموعة كانوا بياخدوا نفس المفتاح؛ الليبل بيفرّقهم.
export const menuKey = (item: MenuItem): string => (item.page ?? '') + ':' + (item.args?.tab ?? '') + ':' + item.label;

export const SECTIONS: Section[] = [
  // الداشبورد: مفيش منيوهات (الشجرة المعتمدة)
  { key: 'dashboard', label: 'الداشبورد', home: 'home', icon: 'dashboard', items: [] },
  {
    key: 'sales', label: 'المبيعات والعملاء', home: 'families', icon: 'sales', items: [
      { label: 'الأسر', page: 'families' },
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
    key: 'education', label: 'التعليم', home: 'teachers', icon: 'education', items: [
      { label: 'المدرسين', page: 'teachers' },
      { label: 'الاشتراكات', page: 'subscriptions' },
      { label: 'الحصص', page: 'lessons' },
      { label: 'تقارير التقدم', page: 'progressReports' },
    ],
  },
  {
    key: 'accounts', label: 'الحسابات', home: 'billing', icon: 'accounting', items: [
      // التسميات من جدول المقارنة المعتمد 5 ديسمبر 2026 (ملف التسميات النهائي) — أسماء أودو حرفيًا، ممنوع نخترع.
      // «لوحة البيانات» → رئيسية القسم (حاليًا الفواتير، وتتوجّه لداشبورد الحسابات أول ما توصل من المنفّذ)
      { label: 'لوحة البيانات', page: 'billing' },
      // قرار المنسق 5 ديسمبر 2026: الشاشة كانت موجودة بس مدفونة جوه «العملاء» فمحدش لاقاها — بند ظاهر تحت الحسابات
      // (الباقات الأول والأسعار تحتها جوه الشاشة نفسها). الظهور للمالك والأدمن بس بحكم صلاحية الصفحة نفسها.
      { label: 'الباقات والأسعار', page: 'prices' },
      { label: 'العملاء', children: [
        { label: 'فواتير الأسر', page: 'billing' },
        // إضافة وهّابي معتمدة: في أودو زرار جوه شاشة الفواتير، عندنا بند ظاهر لحد ما الشاشة تتظبط
        { label: 'إصدار فاتورة', page: 'issueInvoice' },
        { label: 'إشعارات دائنة', page: 'corrections' }, // الإشعارات الدائنة جوّه شاشة المدينين المتأخرين
        { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
        { label: 'الأسر', page: 'families' }, // نفس صفحة قسم المبيعات — زي أودو: العملاء في المنيوهين
      ] },
      { label: 'المحاسبة', children: [
        { label: 'العمليات', page: 'ledgerTreasury' }, // أقرب صفحة موجودة لحركة الحسابات
      ] },
      { label: 'مراجعة', children: [
        { label: 'سجل المراجعة', page: 'ledgerAudit' },
        { label: 'ميزان المراجعة', page: 'ledgerReports' },
        { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
        { label: 'فواتير صادرة غير مسددة', page: 'billing' }, // الفلتر نفسه جوه شاشة الفواتير
        { label: 'الفواتير الصادرة', page: 'billing' },
      ] },
      { label: 'إعداد التقارير', children: [
        { label: 'الأرباح والخسائر', page: 'ledgerReports' },
        { label: 'ميزان المراجعة', page: 'ledgerReports' },
        // مؤقت (اعتماد المنسق 5 ديسمبر): المنفّذ بيبني كشف حساب الأسرة كصفحة مستقلة — يتربط بصفحة حقيقية أول ما تخلص، مش placeholder دائم
        { label: 'المدينون المتأخرون', page: 'corrections' }, // فواتير الأسر المتأخرة + الإشعارات الدائنة
        // بند م20 (6 ديسمبر 2026): أعمار الديون — شاشة قراءة مستقلة جنب المدينين المتأخرين.
        { label: 'أعمار الديون', page: 'aging' },
        { label: 'التقرير المالي', page: 'ledgerReports' },
        // «United States 1099 Report» اتشالت بقرار المنسق 5 ديسمبر: إقرار IRS أمريكي مالوش معنى لأكاديمية في مصر
      ] },
      { label: 'البيانات', children: [
        { label: 'الإعدادات', page: 'financeSettings' },
        { label: 'شجرة الحسابات', page: 'ledgerAccounts' },
        { label: 'الحسابات', page: 'ledgerAccounts' },
        { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
        { label: 'تذكيرات الفاتورة', page: 'billing', args: { tab: 'requests' } },
        { label: 'العملة', page: 'exchangeRates' },
        // إضافة وهّابي معتمدة تحت «العملة»
        { label: 'مصدر سعر الصرف', page: 'fxSettings' },
      ] },
      // بنود وهّابي مش موجودة في أودو — بعد الستة (اعتماد المنسق 5 ديسمبر 3:06 م)
      { label: 'المصروفات', page: 'expenses' },
      { label: 'المرتبات', children: [
        { label: 'العاملين', page: 'staff' },
        { label: 'مرتبات العاملين', page: 'staffPayroll' },
        { label: 'الصرف الإعلاني', page: 'adSpend' },
        { label: 'المرتبات', page: 'payroll' },
        { label: 'استحقاقات المدرسين', page: 'payrollRead' },
        { label: 'مرتباتي', page: 'payrollOwn' },
      ] },
    ],
    settings: { label: 'إعدادات الحسابات', page: 'financeSettings' },
  },
  {
    key: 'reports', label: 'التقارير', home: 'reports', icon: 'reports', items: [
      { label: 'التقارير', page: 'reports' },
      { label: 'لوحة القرارات', page: 'decisionMetrics' },
    ],
  },
  {
    key: 'settings', label: 'الإعدادات', home: 'settings', icon: 'settings', items: [
      { label: 'الإعدادات', page: 'settings' },
      { label: 'المستخدمين', page: 'users' },
      { label: 'صحة السيستم', page: 'systemHealth' },
      { label: 'الاستيراد', page: 'imports' },
      { label: 'حسابي', page: 'account' },
    ],
  },
];

/** ترتيب أيقونات صفحة الأقسام (ترتيب أحمد 4 ديسمبر) — الأسماء والروابط والأيقونات نفسها من SECTIONS، مفيش نسخة تانية. */
export const LAUNCHER_ORDER: SectionKey[] = ['sales', 'accounts', 'education', 'reports', 'settings', 'dashboard'];
export const sectionByKey = (key: SectionKey): Section => SECTIONS.find(s => s.key === key) ?? SECTIONS[0]!;

const tabOf = (args: PageArgs | undefined) => (args?.tab ?? '');
/** نفس الصفحة بنفس التاب — التاب جزء من هوية البند (المدفوعات ≠ الفواتير وإن كانا نفس الصفحة). */
export const sameItem = (item: MenuItem, page: Page, args: PageArgs) =>
  item.page !== undefined && item.page === page && tabOf(item.args) === tabOf(args);
/** القسم اللي بيحتوي الصفحة الحالية — لشريط الشل (نفس منطق المسار القديم). */
/** صفحات سجل مفتوح بتتبع صفحة قايمة (مش بنود منيو): القسم والمسار بييجوا من القايمة. */
export const DETAIL_PARENT: Partial<Record<Page, Page>> = { progressReport: 'progressReports' };
export function sectionForRoute(page: Page, args: PageArgs): Section {
  const parent = DETAIL_PARENT[page];
  if (parent) return sectionForRoute(parent, {});
  const exact = SECTIONS.find(s => s.items.some(i => itemMatches(i, page, args)));
  if (exact) return exact;
  return SECTIONS.find(s => s.items.some(i => itemPages(i).some(l => l.page === page)) || s.settings?.page === page) ?? SECTIONS[0]!;
}
/** البند أو أي ولد فيه بيطابق المسار الحالي — عشان المجموعة المفتوحة تتعلّم كنشطة. */
export const itemMatches = (item: MenuItem, page: Page, args: PageArgs): boolean =>
  sameItem(item, page, args) || (item.children ?? []).some(c => itemMatches(c, page, args));
/** كل الصفحات اللي تحت بند (للتنقّل المباشر وقائمة كل الصفحات المخفية). */
export const itemPages = (item: MenuItem): MenuItem[] => item.page ? [item] : (item.children ?? []).flatMap(itemPages);

/** منيوهات القسم المسموحة للحساب: البنود المبنية الممنوعة بتتشال، والمجموعة اللي فاضية بعد الحذف بتتشال.
 *  قرار أحمد 5 ديسمبر 2026: الشاشات غير المستخدمة اتشالت من الكود خالص — مفيش بند بيوعد بحاجة مش موجودة. */
export function visibleItems(me: Me, section: Section): MenuItem[] {
  const childVisible = (c: MenuItem) => !!c.page && canOpenPage(me, c.page);
  return section.items.flatMap(item => {
    if (item.page) return canOpenPage(me, item.page) ? [item] : [];
    const children = (item.children ?? []).filter(childVisible);
    return children.length ? [{ ...item, children }] : [];
  });
}
export const sectionSettings = (me: Me, section: Section) => (section.settings && canOpenPage(me, section.settings.page!) ? section.settings : null);
