import { canOpenPage, type Page } from '../access';
import { IDENTITY_ROWS, pageRow, routeOf, routeRow } from '../routes/resolve';
import type { RouteKey } from '../routes/table';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';

// أقسام الشل المشترك — المصدر المركزي الوحيد لتعريفات المنيوهات (بند 7 من مواصفة أحمد 5 ديسمبر 2026):
// الشجرة المعتمدة من أحمد حرفيًا. منيو ليها صب بتفتح منسدلة مستوى واحد، ومنيو من غير صب = رابط مباشر.
// شريط الحسابات بيطابق شجرة قسم المحاسبة في أودو 19 بالترتيب (مرجع أحمد 5 ديسمبر، اعتماد المنسق 3:06 م):
// ممنوع تكرار الشجرة دي في أي ملف تاني.
export type SectionKey = 'dashboard' | 'sales' | 'education' | 'accounts' | 'reports' | 'settings';
export type MenuItem = { label: string; page?: Page; args?: PageArgs; route?: RouteKey; children?: MenuItem[] };
/** بند منيو من سطر في جدول المسارات: الاسم والصفحة والتاب كلهم من السطر — ممنوع بند منيو بنص مكتوب بالإيد.
 *  المجموعات (بند ليه صب) بس هي اللي ليها اسم هنا، لأنها مش مسار. */
export const m = (key: RouteKey): MenuItem => {
  const row = routeRow(key), target = routeOf(row);
  return { label: row.label, page: target.page, ...(target.args.tab ? { args: { tab: target.args.tab } } : {}), route: key };
};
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
      m('families'),
      m('pipeline'),
      { label: 'المحادثات', children: [
        m('conversations'),
        m('broadcasts'),
      ] },
      m('trials'),
      m('tasks'),
    ],
  },
  {
    key: 'education', label: 'التعليم', home: 'teachers', icon: 'education', items: [
      m('teachers'),
      m('subscriptions'),
      m('lessons'),
      m('progressReports'),
    ],
  },
  {
    key: 'accounts', label: 'الحسابات', home: 'billing', icon: 'accounting', items: [
      // التسميات من جدول المقارنة المعتمد 5 ديسمبر 2026 (ملف التسميات النهائي) — أسماء أودو حرفيًا، ممنوع نخترع.
      // «لوحة البيانات» → رئيسية القسم (حاليًا الفواتير، وتتوجّه لداشبورد الحسابات أول ما توصل من المنفّذ)
      m('menu.accountsDashboard'),
      // قرار المنسق 5 ديسمبر 2026: الشاشة كانت موجودة بس مدفونة جوه «العملاء» فمحدش لاقاها — بند ظاهر تحت الحسابات
      // (الباقات الأول والأسعار تحتها جوه الشاشة نفسها). الظهور للمالك والأدمن بس بحكم صلاحية الصفحة نفسها.
      m('prices'),
      { label: 'العملاء', children: [
        m('billing'),
        // إضافة وهّابي معتمدة: في أودو زرار جوه شاشة الفواتير، عندنا بند ظاهر لحد ما الشاشة تتظبط
        m('issueInvoice'),
        m('menu.creditNotes'), // الإشعارات الدائنة جوّه شاشة المدينين المتأخرين
        m('billing.payments'),
        m('families'), // نفس صفحة قسم المبيعات — زي أودو: العملاء في المنيوهين
      ] },
      { label: 'المحاسبة', children: [
        m('menu.operations'), // أقرب صفحة موجودة لحركة الحسابات
      ] },
      { label: 'مراجعة', children: [
        m('ledgerAudit'),
        m('ledgerReports.trial_balance'),
        m('billing.payments'),
        m('menu.unpaidIssued'), // الفلتر نفسه جوه شاشة الفواتير
        m('menu.issued'),
      ] },
      { label: 'إعداد التقارير', children: [
        m('ledgerReports.income_statement'),
        m('ledgerReports.trial_balance'),
        // مؤقت (اعتماد المنسق 5 ديسمبر): المنفّذ بيبني كشف حساب الأسرة كصفحة مستقلة — يتربط بصفحة حقيقية أول ما تخلص، مش placeholder دائم
        m('corrections'), // فواتير الأسر المتأخرة + الإشعارات الدائنة
        // بند م20 (6 ديسمبر 2026): أعمار الديون — شاشة قراءة مستقلة جنب المدينين المتأخرين.
        m('aging'),
        m('menu.financialReport'),
        // «United States 1099 Report» اتشالت بقرار المنسق 5 ديسمبر: إقرار IRS أمريكي مالوش معنى لأكاديمية في مصر
      ] },
      { label: 'البيانات', children: [
        m('menu.accountsSettings'),
        m('ledgerAccounts'),
        m('menu.accounts'),
        m('billing.payments'),
        m('menu.invoiceReminders'),
        m('menu.currency'),
        // إضافة وهّابي معتمدة تحت «العملة»
        m('fxSettings'),
      ] },
      // بنود وهّابي مش موجودة في أودو — بعد الستة (اعتماد المنسق 5 ديسمبر 3:06 م)
      m('menu.expenses'),
      { label: 'المرتبات', children: [
        m('staff'),
        m('staffPayroll'),
        m('adSpend'),
        m('menu.payroll'),
        m('payrollRead'),
        m('payrollOwn'),
      ] },
    ],
    settings: m('financeSettings'),
  },
  {
    key: 'reports', label: 'التقارير', home: 'reports', icon: 'reports', items: [
      m('reports'),
      m('decisionMetrics'),
    ],
  },
  {
    key: 'settings', label: 'الإعدادات', home: 'settings', icon: 'settings', items: [
      m('settings'),
      m('users'),
      m('systemHealth'),
      m('imports'),
      m('account'),
    ],
  },
];

/** ترتيب أيقونات صفحة الأقسام (ترتيب أحمد 4 ديسمبر) — الأسماء والروابط والأيقونات نفسها من SECTIONS، مفيش نسخة تانية. */
export const LAUNCHER_ORDER: SectionKey[] = ['sales', 'accounts', 'education', 'reports', 'settings', 'dashboard'];
export const sectionByKey = (key: SectionKey): Section => SECTIONS.find(s => s.key === key) ?? SECTIONS[0]!;


/** نفس الصفحة بنفس التاب — التاب جزء من هوية البند (المدفوعات ≠ الفواتير وإن كانا نفس الصفحة). */
// التاب الفعّال: من غير ?tab= الصفحة = تابها الافتراضي (defaultTab في جدول المسارات).
const tabOf = (page: Page, args: PageArgs | undefined) => (args?.tab ?? pageRow(page).defaultTab ?? '');
export const sameItem = (item: MenuItem, page: Page, args: PageArgs) =>
  item.page !== undefined && item.page === page && tabOf(page, item.args) === tabOf(page, args);
/** القسم اللي بيحتوي الصفحة الحالية — لشريط الشل (نفس منطق المسار القديم). */
/** صفحات سجل مفتوح بتتبع صفحة قايمة (مش بنود منيو): القسم والمسار بييجوا من القايمة. */
// مشتق من عمود parent في جدول المسارات (سطر الصفحة الأساسي) — مش قايمة تانية.
export const DETAIL_PARENT: Partial<Record<Page, Page>> = Object.fromEntries(
  IDENTITY_ROWS.filter(r => r.key === r.page && r.parent).map(r => [r.page, routeRow(r.parent!).page]));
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
