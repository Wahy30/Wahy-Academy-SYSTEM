import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';
import { routeByKey, type Route } from '../routes';

// أقسام الشل المشترك — الشجرة المعتمدة من أحمد حرفيًا (بند 7 من مواصفة 5 ديسمبر 2026).
// منيو ليها صب بتفتح منسدلة مستوى واحد، ومنيو من غير صب = رابط مباشر.
// شريط الحسابات بيطابق شجرة قسم المحاسبة في أودو 19 بالترتيب (مرجع أحمد 5 ديسمبر، اعتماد المنسق 3:06 م).
// الصفحة والتاب مش مكتوبين هنا: البند بيشاور على مسار في routes.ts، فالاسم والصلاحية والشريط من مصدر واحد.
// اسم البند في المنيو بيفضل مكتوب بالإيد لأنه قرار واجهة معتمد (اسم أودو) وممكن الشاشة الواحدة تظهر في أكتر من
// مجموعة باسم مناسب لمكانها — ده مش تكرار للمسار، ده اسم بند. أسماء الشاشات نفسها في الجدول بس.
export type SectionKey = 'dashboard' | 'sales' | 'education' | 'accounts' | 'reports' | 'settings';
export type MenuItem = { label: string; page?: Page; args?: PageArgs; route?: string; children?: MenuItem[] };
export type Section = { key: SectionKey; label: string; home: Page; items: MenuItem[]; settings?: MenuItem };

/** بند منيو بيربط على مسار موجود. المسار مش معروف ← خطأ وقت التحميل، مش بند ميت في الشاشة. */
function item(routeKey: string, label: string, children?: MenuItem[]): MenuItem {
  const route: Route | undefined = routeByKey(routeKey);
  if (!route) throw new Error('بند منيو بيشاور على مسار مش موجود: ' + routeKey);
  return { label, route: route.key, page: route.page, args: route.args, children };
}
/** مجموعة منيو من غير رابط (صب) — بتتفتح منسدلة. */
function group(label: string, children: MenuItem[]): MenuItem { return { label, children }; }

// مفتاح React لأي بند منيو — المصدر الوحيد (6 ديسمبر 2026). كان (page + tab) وبس، وبندين
// بيوصلوا لنفس الصفحة في نفس المجموعة كانوا بياخدوا نفس المفتاح؛ الليبل بيفرّقهم.
export const menuKey = (item: MenuItem): string => (item.route ?? item.page ?? '') + ':' + (item.args?.tab ?? '') + ':' + item.label;

export const SECTIONS: Section[] = [
  // الداشبورد: مفيش منيوهات (الشجرة المعتمدة)
  { key: 'dashboard', label: 'الداشبورد', home: 'home', items: [] },
  {
    key: 'sales', label: 'المبيعات والأسر', home: 'families', items: [
      item('families', 'الأسر'),
      item('pipeline', 'مراحل المبيعات'),
      group('المحادثات', [
        item('conversations', 'المحادثات'),
        item('broadcasts', 'الإرسال لشريحة'),
      ]),
      item('trials', 'التجارب'),
      item('tasks', 'المهام'),
    ],
  },
  {
    key: 'education', label: 'التعليم', home: 'teachers', items: [
      item('teachers', 'المدرسين'),
      item('subscriptions', 'الاشتراكات'),
      item('lessons', 'الحصص'),
      item('progressReports', 'تقارير التقدم'),
      item('teacherMonthly', 'كشف المدرس الشهري'),
    ],
  },
  {
    key: 'accounts', label: 'الحسابات', home: 'billing', items: [
      // التسميات من جدول المقارنة المعتمد 5 ديسمبر 2026 (ملف التسميات النهائي) — أسماء أودو حرفيًا، ممنوع نخترع.
      // قرار أحمد 8 ديسمبر 2026 (12:59 ص): بند «لوحة البيانات» اتشال. كان بيشاور على نفس مسار «فواتير الأسر»
      // بالحرف (`billing`) من غير أي محتوى خاص بيه، فالقسم بيفتح على الفواتير علطول (`home: 'billing'`)،
      // ومفيش صفحة لوحة بيانات وسيطة أصلاً. الاسمين لنفس المسار = عيب تسمية، مش تابين.
      group('حسابات الأسر', [
        item('billing', 'فواتير الأسر'),
        // إضافة وهّابي معتمدة: في أودو زرار جوه شاشة الفواتير، عندنا بند ظاهر لحد ما الشاشة تتظبط
        item('issueInvoice', 'إصدار فاتورة'),
        item('billing.payments', 'المدفوعات'),
        item('families', 'الأسر'), // نفس صفحة قسم المبيعات — زي أودو: العملاء في المنيوهين
      ]),
      group('المحاسبة', [
        item('ledgerTreasury', 'العمليات'), // أقرب صفحة موجودة لحركة الحسابات
      ]),
      group('مراجعة', [
        // قرار ٨ ديسمبر ٢٠٢٦: «التصحيحات» (عكس دفعة · إشعار دائن · المرتجعات) كانت موجودة في الشجرة مرتين
        // باسم «المدينون المتأخرون»، فما حد لاقى شاشة المرتجعات. اسم واحد في مكان واحد، زي ما أحمد قرر
        // في «لوحة البيانات»: الاسمين لنفس المسار عيب تسمية.
        item('corrections', 'التصحيحات'),
        item('billing.requests', 'طلبات الدفع المعلّقة'), // قرار المنسق ٧ ديسمبر ٢٠٢٦
        item('ledgerAudit', 'سجل المراجعة'),
        item('ledgerReports', 'ميزان المراجعة'),
        item('billing.payments', 'المدفوعات'),
        item('billing.unsettled', 'فواتير صادرة غير مسددة'), // تاب بفلتره: الحالة صادرة وغير مسددة
        item('billing.issued', 'الفواتير الصادرة'), // تاب بفلتره: كل الصادر (مش الملغاة)
      ]),
      group('إعداد التقارير', [
        item('ledgerReports', 'الأرباح والخسائر'),
        item('ledgerReports', 'ميزان المراجعة'),
        item('aging', 'أعمار الديون'), // بند م20 (6 ديسمبر 2026)
        item('ledgerReports', 'التقرير المالي'),
      ]),
      group('البيانات', [
        item('financeSettings', 'الإعدادات'),
        item('ledgerAccounts', 'شجرة الحسابات'),
        item('ledgerAccounts', 'الحسابات'),
        item('billing.payments', 'المدفوعات'),
        item('exchangeRates', 'العملة'),
        item('fxSettings', 'مصدر سعر الصرف'),
      ]),
      // بنود وهّابي مش موجودة في أودو — بعد الستة (اعتماد المنسق 5 ديسمبر 3:06 م)
      item('expenses', 'المصروفات'),
      group('المرتبات', [
        item('staff', 'العاملين'),
        item('staffPayroll', 'مرتبات العاملين'),
        item('adSpend', 'الصرف الإعلاني'),
        item('payroll', 'المرتبات'),
        item('payrollRead', 'استحقاقات المدرسين'),
        // م14 (٩ ديسمبر ٢٠٢٦): أسعار الساعة جنب الاستحقاقات — الاستحقاق بيتحسب من الحصص، والسعر مدخل بيغذّيه.
        item('teacherRates', 'أسعار المدرسين'),
        item('payrollOwn', 'مرتباتي'),
      ]),
      // قرار أحمد 8 ديسمبر 2026 (1:06 ص): «الباقات والأسعار» آخر الشريط العلوي (أقصى الشمال في RTL) بعد
      // «المرتبات». الشاشة كانت مدفونة جوه «العملاء» (قرار المنسق 5 ديسمبر) — الترتيب هنا هو المصدر الوحيد،
      // مش CSS.
      item('prices', 'الباقات والأسعار'),
    ],
    settings: item('financeSettings', 'إعدادات الحسابات'),
  },
  {
    key: 'reports', label: 'التقارير', home: 'reports', items: [
      item('reports', 'التقارير'),
      item('decisionMetrics', 'لوحة القرارات'),
    ],
  },
  {
    key: 'settings', label: 'الإعدادات', home: 'settings', items: [
      item('settings', 'الإعدادات'),
      item('users', 'المستخدمين'),
      item('systemHealth', 'صحة السيستم'),
      item('imports', 'الاستيراد'),
      item('account', 'حسابي'),
    ],
  },
];

/** بصمة فلاتر البند: كل args ما عدا السجل (`record`) والأنماط (`*`) — التاب والفلاتر جزء من هوية البند. */
const argsSignature = (args: PageArgs | undefined): string =>
  Object.entries(args ?? {})
    .filter(([k, v]) => k !== 'record' && v !== '*')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => k + '=' + v)
    .join('&');
/** نفس الصفحة بنفس الفلاتر — «المدفوعات» ≠ «فواتير الأسر» ≠ «الفواتير الصادرة» وإن كانوا نفس الشاشة.
 *  قرار أحمد 7 ديسمبر 2026: تاب واحد بس بيتعلّم active، فالبصمة لازم تشمل الفلتر مش التاب بس. */
export const sameItem = (item: MenuItem, page: Page, args: PageArgs) =>
  item.page !== undefined && item.page === page && argsSignature(item.args) === argsSignature(args);
/** القسم اللي بيحتوي الصفحة الحالية — لشريط الشل. */
/** صفحات سجل مفتوح بتتبع صفحة قايمة (مش بنود منيو): القسم والمسار بييجوا من القايمة. */
// الأب لازم يتكتب هنا كمان مش في `routes.ts` بس: المنيو بيقرا من هنا والشريط بيقرا من هناك،
// ولو واحد منهم ناقص الصفحة بتتعلّم تحت الداشبورد في الشريط وتحت التعليم في المنيو (routes-table مسكها).
export const DETAIL_PARENT: Partial<Record<Page, Page>> = { progressReport: 'progressReports', progressMonthly: 'progressReports' };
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
 *  قرار أحمد 5 ديسمبر 2026: الشاشات غير المستخدمة اتشالت من الكود خالص — مفيش بند بيوعد بحاجة مش موجودة.
 *  الصلاحية هنا هي صلاحية الصفحة (زي الأول). صلاحية التاب معلنة في جدول المسارات ومتستاة،
 *  وتشغيلها هنا بيغيّر بند المنيو اللي المحاسب والمبيعات بيشوفوه — قرار للأب مش لم١. */
export function visibleItems(me: Me, section: Section): MenuItem[] {
  const childVisible = (c: MenuItem) => !!c.page && canOpenPage(me, c.page);
  return section.items.flatMap(item => {
    if (item.page) return canOpenPage(me, item.page) ? [item] : [];
    const children = (item.children ?? []).filter(childVisible);
    return children.length ? [{ ...item, children }] : [];
  });
}
export const sectionSettings = (me: Me, section: Section) => (section.settings && canOpenPage(me, section.settings.page!) ? section.settings : null);
