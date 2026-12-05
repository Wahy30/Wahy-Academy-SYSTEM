// شجرة المنيو النهائية (اتفاق 3/3 — 4 ديسمبر 2026). الملف الوحيد اللي بيتعدّل لما الشجرة تتغيّر.
// الشكل: منيو رئيسية (6 كحد أقصى) ← مجموعة ← بند (بند = صفحة). التبويبات جوّه الصفحة، مش بنود هنا.
import type { Page } from '../access';
import type { PageArgs } from '../hash-route';

export type OdooMenuItem = { id: string; name: string; xmlid: string; page?: Page; args?: PageArgs; children?: OdooMenuItem[] };
export const MAX_TOP_MENUS = 6;

const leaf = (path: string, name: string, page: Page, args?: PageArgs): OdooMenuItem =>
  ({ id: path, name, xmlid: 'wahy.' + path, page, args });
const group = (path: string, name: string, children: OdooMenuItem[]): OdooMenuItem =>
  ({ id: path, name, xmlid: 'wahy.' + path, children });
const top = (path: string, name: string, children: OdooMenuItem[], page?: Page): OdooMenuItem =>
  ({ id: path, name, xmlid: 'wahy.' + path, page, children });

export const MENUS: OdooMenuItem[] = [
  top('home', 'الرئيسية', [
    group('home.nav', 'التنقل', [leaf('home.nav.launcher', 'أقسام النظام', 'launcher')]),
    group('home.follow', 'المتابعة', [leaf('home.follow.dash', 'لوحة المتابعة', 'home')]),
  ], 'launcher'),

  top('sales', 'المبيعات والعملاء', [
    group('sales.customers', 'العملاء', [
      leaf('sales.customers.families', 'الأسر والعملاء', 'families'),
      leaf('sales.customers.pipeline', 'مراحل المبيعات', 'pipeline'),
    ]),
    group('sales.comms', 'التواصل', [
      leaf('sales.comms.conversations', 'المحادثات', 'conversations'),
      leaf('sales.comms.broadcasts', 'الرسائل الجماعية', 'broadcasts'),
    ]),
    group('sales.follow', 'المتابعة', [
      leaf('sales.follow.trials', 'الحصص التجريبية', 'trials'),
      leaf('sales.follow.tasks', 'المهام', 'tasks'),
    ]),
  ], 'families'),

  top('education', 'التعليم', [
    group('education.team', 'فريق التدريس', [leaf('education.team.teachers', 'المدرسون', 'teachers')]),
    group('education.study', 'الدراسة', [
      leaf('education.study.subscriptions', 'الاشتراكات', 'subscriptions'),
      leaf('education.study.lessons', 'الحصص', 'lessons'),
    ]),
  ], 'teachers'),

  top('accounts', 'الحسابات', [
    group('accounts.invoices', 'الفواتير', [
      leaf('accounts.invoices.billing', 'الفواتير والمدفوعات', 'billing'),
      leaf('accounts.invoices.issue', 'إصدار فاتورة', 'issueInvoice'),
      leaf('accounts.invoices.corrections', 'المتأخرات والتصحيحات', 'corrections'),
      leaf('accounts.invoices.prices', 'الباقات والأسعار', 'prices'),
    ]),
    group('accounts.spend', 'المصروفات', [leaf('accounts.spend.expenses', 'المصروفات والصرف الإعلاني', 'expenses')]),
    group('accounts.payroll', 'الرواتب', [
      leaf('accounts.payroll.manage', 'إدارة رواتب المدرسين', 'payroll'),
      leaf('accounts.payroll.read', 'مستحقات المدرسين (عرض فقط)', 'payrollRead'),
      leaf('accounts.payroll.own', 'مستحقاتي', 'payrollOwn'),
    ]),
    group('accounts.money', 'الأرصدة والتحويلات', [
      leaf('accounts.money.accounts', 'الحسابات المالية', 'ledgerAccounts'),
      leaf('accounts.money.treasury', 'الأرصدة والتحويلات', 'ledgerTreasury'),
      leaf('accounts.money.fx', 'أسعار الصرف', 'exchangeRates'),
    ]),
    group('accounts.audit', 'الرقابة', [leaf('accounts.audit.ledger', 'سجل التغييرات المحاسبية', 'ledgerAudit')]),
  ], 'billing'),

  top('reports', 'التقارير', [
    group('reports.performance', 'أداء الأكاديمية', [
      leaf('reports.performance.reports', 'تقارير الأداء', 'reports'),
      leaf('reports.performance.decision', 'مؤشرات اتخاذ القرار', 'decisionMetrics'),
    ]),
    group('reports.students', 'تقدم الطلاب', [leaf('reports.students.progress', 'تقارير التقدم', 'progressReports')]),
    group('reports.finance', 'التقارير المالية', [leaf('reports.finance.ledger', 'تقارير الحسابات وإقفال الشهر', 'ledgerReports')]),
  ], 'reports'),

  top('settings', 'الإعدادات', [
    group('settings.general', 'الإعدادات', [
      leaf('settings.general.main', 'الإعدادات العامة', 'settings'),
      leaf('settings.general.finance', 'إعدادات الحسابات', 'financeSettings'),
      leaf('settings.general.fx', 'مصدر سعر الصرف', 'fxSettings'),
    ]),
    group('settings.users', 'المستخدمون', [leaf('settings.users.list', 'المستخدمون', 'users')]),
    group('settings.ops', 'تشغيل النظام', [
      leaf('settings.ops.health', 'حالة النظام', 'systemHealth'),
      leaf('settings.ops.imports', 'استيراد البيانات', 'imports'),
    ]),
    group('settings.me', 'الحساب الشخصي', [leaf('settings.me.account', 'حسابي', 'account')]),
  ], 'settings'),
];

/** يشيل من الشجرة أي بند/مجموعة/منيو رئيسية مش مسموح للدور الحالي يشوفها.
 *  المنيو الرئيسية بتفضل لو عندها أطفال مسموحين، والبند اللي صفحته ممنوعة بيتشال. */
export function menusFor(menus: OdooMenuItem[], canOpen: (page: Page) => boolean): OdooMenuItem[] {
  return menus.flatMap((m) => {
    const children = m.children ? menusFor(m.children, canOpen) : [];
    const selfOk = !!m.page && canOpen(m.page);
    if (!children.length && !selfOk) return [];
    const kept: OdooMenuItem = { ...m };
    // منيو رئيسية صفحتها ممنوعة بس عندها أطفال مسموحين: تتشال منها الصفحة نفسها
    if (!selfOk) { delete kept.page; delete kept.args; }
    if (m.children) kept.children = children;
    return [kept];
  });
}
